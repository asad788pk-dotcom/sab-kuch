import 'package:flutter/material.dart';
import 'package:flutter_core/flutter_core.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../app/config.dart';
import '../../../app/providers.dart';
import '../data/auth_repository.dart';

class LoginScreen extends ConsumerStatefulWidget {
  const LoginScreen({super.key});
  @override
  ConsumerState<LoginScreen> createState() => _LoginScreenState();
}

class _LoginScreenState extends ConsumerState<LoginScreen> {
  final _phone = TextEditingController(text: demoMode ? '0301 4445566' : '');
  final _code = TextEditingController();
  final _server = TextEditingController(
      text: serverChosen
          ? apiBase
              .replaceFirst(RegExp(r'^http://'), '')
              .replaceFirst(RegExp(r':4000$'), '')
          : '');
  String? _sentTo, _error;
  bool _usesPassword = false; // server: number + password, no SMS
  bool _hide = true; // password dots
  int _wait = 0; // seconds until "Code dobara bhejein" works
  int _sends = 0; // restarts the countdown on every send
  bool _busy = false;

  RiderAuth get _auth => RiderAuth(ref.read(apiClientProvider));

  Future<void> _send() => _run(() async {
        if (askServer) {
          final typed = _server.text.trim();
          if (typed.isEmpty)
            throw Exception(
                'Pehle "Server ka address" likhein: jo aap ko test ke liye bheja gaya (ghar ke Wi-Fi par: WIFI-START.bat ki window mein).');
          if (!await serverReachable(normaliseServer(typed))) {
            throw Exception(
                '"$typed" par server nahi mila. Address dobara check karein (jo aap ko bheja gaya). '
                'Server band ho sakta hai: test chalane wale se poochein.');
          }
          await ref.read(sessionProvider.notifier).saveServer(typed);
          ref.invalidate(apiClientProvider);
        }
        final bad = phoneProblem(_phone.text);
        if (bad != null) throw Exception(bad);
        final sent = await _auth.requestOtp(_phone.text.trim());
        setState(() {
          _sentTo = sent.phone;
          _usesPassword = sent.usesPassword;
          _wait = sent.resendAfterSec;
          _sends++;
          _code.clear();
        });
      });

  Future<void> _login() => _run(() async {
        final t = await _auth.passwordLogin(_sentTo!, _code.text);
        await ref
            .read(sessionProvider.notifier)
            .signIn(t.access, _sentTo!, refreshToken: t.refresh);
      });

  Future<void> _run(Future<void> Function() f) async {
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await f();
    } catch (e) {
      setState(() {
        _error = e is Exception && e.toString().startsWith('Exception: ')
            ? e.toString().substring(11)
            : friendlyError(e);
        final w = retryAfterSec(e);
        if (w != null) {
          _wait = w;
          _sends++;
        }
      });
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context).textTheme;
    return Scaffold(
      backgroundColor: SkColors.plum,
      body: SafeArea(
        child: ListView(padding: const EdgeInsets.all(24), children: [
          const SizedBox(height: 40),
          Text('SAB KUCH',
              style: t.displaySmall!.copyWith(
                  fontWeight: FontWeight.w900, color: SkColors.brand)),
          Text('Rider',
              style: t.headlineSmall!
                  .copyWith(color: Colors.white, fontWeight: FontWeight.w700)),
          const SizedBox(height: 20),
          if (_sentTo == null)
            const SkTrustPoints(dark: true, points: [
              (
                Icons.two_wheeler,
                'Qareeb ke orders, har delivery ki kamai foran wallet mein'
              ),
              (
                Icons.timer_outlined,
                'Har qadam par timer: kab pahunchna hai saaf likha'
              ),
              (Icons.lock_outline, 'Customer ka code sirf darwazay par'),
            ]),
          const SizedBox(height: 12),
          Card(
            child: Padding(
              padding: const EdgeInsets.all(18),
              child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    if (_sentTo == null) ...[
                      if (askServer) ...[
                        TextField(
                          controller: _server,
                          keyboardType: TextInputType.url,
                          decoration: const InputDecoration(
                              labelText: 'Server ka address',
                              hintText: 'jaise abc.trycloudflare.com',
                              helperText:
                                  'Jo address aap ko bheja gaya'),
                        ),
                        const SizedBox(height: 12),
                      ],
                      TextField(
                        controller: _phone,
                        keyboardType: TextInputType.phone,
                        onChanged: (_) => setState(() {}),
                        decoration: InputDecoration(
                            labelText: 'Mobile number',
                            helperText: phoneCounter(_phone.text)),
                      ),
                      const SizedBox(height: 14),
                      FilledButton(
                        onPressed: _busy ? null : _send,
                        child: const Text('Aage'),
                      ),
                    ] else if (_usesPassword) ...[
                      Text('$_sentTo ka password likhein.'),
                      const SizedBox(height: 10),
                      TextField(
                        controller: _code,
                        obscureText: _hide,
                        autocorrect: false,
                        enableSuggestions: false,
                        onSubmitted: (_) => _busy ? null : _login(),
                        decoration: InputDecoration(
                            labelText: 'Password',
                            helperText:
                                'Password nahi hai ya bhool gaye? SAB KUCH office se naya password lein.',
                            helperMaxLines: 2,
                            suffixIcon: IconButton(
                                tooltip: _hide
                                    ? 'Password dikhayein'
                                    : 'Password chhupayein',
                                icon: Icon(_hide
                                    ? Icons.visibility
                                    : Icons.visibility_off),
                                onPressed: () =>
                                    setState(() => _hide = !_hide))),
                      ),
                      const SizedBox(height: 8),
                      FilledButton(
                        onPressed: _busy ? null : _login,
                        child: const Text('Login'),
                      ),
                      TextButton(
                        onPressed:
                            _busy ? null : () => setState(() => _sentTo = null),
                        child: const Text('Number badlein'),
                      ),
                    ] else ...[
                      Text('$_sentTo par code bheja gaya.'),
                      const SizedBox(height: 10),
                      TextField(
                        controller: _code,
                        keyboardType: TextInputType.number,
                        maxLength: 6,
                        decoration: InputDecoration(
                            labelText: 'SMS code',
                            helperText:
                                demoMode ? 'Demo: koi bhi 6 hindsay' : null),
                      ),
                      FilledButton(
                        onPressed: _busy
                            ? null
                            : () => _run(() async {
                                  final t = await _auth.verifyOtp(
                                      _sentTo!, _code.text.trim());
                                  await ref
                                      .read(sessionProvider.notifier)
                                      .signIn(t.access, _sentTo!,
                                          refreshToken: t.refresh);
                                }),
                        child: const Text('Login'),
                      ),
                      ResendCodeButton(
                          key: ValueKey(_sends),
                          waitSec: _wait,
                          onResend: _send),
                    ],
                    if (_error != null)
                      Padding(
                          padding: const EdgeInsets.only(top: 10),
                          child: Text(_error!,
                              style: const TextStyle(color: Colors.red))),
                  ]),
            ),
          ),
        ]),
      ),
    );
  }
}
