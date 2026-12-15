import 'package:flutter/material.dart';
import 'package:flutter_core/flutter_core.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../app/config.dart';
import '../../../app/providers.dart';

/// Phone number -> password (or 6-digit SMS code, if the server uses codes) -> logged in.
class LoginScreen extends ConsumerStatefulWidget {
  const LoginScreen({super.key});
  @override
  ConsumerState<LoginScreen> createState() => _LoginScreenState();
}

class _LoginScreenState extends ConsumerState<LoginScreen> {
  final _phone = TextEditingController(text: demoMode ? '0300 1234567' : '');
  final _code = TextEditingController();
  final _server = TextEditingController(
      text: serverChosen
          ? apiBase
              .replaceFirst(RegExp(r'^http://'), '')
              .replaceFirst(RegExp(r':4000$'), '')
          : '');
  String? _sentTo;
  bool _usesPassword = false; // server: number + password, no SMS
  bool _hide = true; // password dots
  bool _creating = false; // "Naya account": name + new password (number + password servers)
  final _name = TextEditingController();
  final _pw2 = TextEditingController();
  String? _error;
  bool _busy = false;
  int _wait = 0; // seconds until "Code dobara bhejein" works
  int _sends = 0; // restarts the countdown on every send

  Future<void> _run(Future<void> Function() f) async {
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await f();
    } catch (e) {
      setState(() {
        _error = friendlyError(e);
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
        final sent = await ref
            .read(authRepositoryProvider)
            .requestOtp(_phone.text.trim());
        setState(() {
          _sentTo = sent.phone;
          _usesPassword = sent.usesPassword;
          _wait = sent.resendAfterSec;
          _sends++;
          _code.clear();
        });
      });

  Future<void> _create() => _run(() async {
        if (_name.text.trim().length < 3) throw Exception('Apna poora naam likhein.');
        if (_code.text.length < 6) throw Exception('Password kam az kam 6 harf/hindsay ka rakhein.');
        if (_code.text != _pw2.text) throw Exception('Dono password ek jaise likhein.');
        final t = await ref
            .read(authRepositoryProvider)
            .signup(_sentTo!, _code.text, _name.text.trim());
        await ref
            .read(sessionProvider.notifier)
            .signIn(t.access, _sentTo!, refreshToken: t.refresh);
      });

  Future<void> _verify() => _run(() async {
        final repo = ref.read(authRepositoryProvider);
        final t = _usesPassword
            ? await repo.passwordLogin(_sentTo!, _code.text)
            : await repo.verifyOtp(_sentTo!, _code.text.trim());
        await ref
            .read(sessionProvider.notifier)
            .signIn(t.access, _sentTo!, refreshToken: t.refresh);
      });

  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context).textTheme;
    return Scaffold(
      body: SafeArea(
        child: ListView(padding: const EdgeInsets.all(24), children: [
          const SizedBox(height: 24),
          Row(children: [
            Container(
              width: 52,
              height: 52,
              decoration: BoxDecoration(
                  color: SkColors.brand,
                  borderRadius: BorderRadius.circular(16)),
              child: const Icon(Icons.local_pharmacy,
                  color: Colors.white, size: 30),
            ),
            const SizedBox(width: 12),
            Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text('SAB KUCH',
                  style: t.headlineMedium!.copyWith(
                      fontWeight: FontWeight.w900, color: SkColors.brand)),
              Text('Dawai ghar par, Multan mein',
                  style: t.titleSmall!.copyWith(color: Colors.black54)),
            ]),
          ]),
          const SizedBox(height: 24),
          if (_sentTo == null)
            const SkTrustPoints(points: [
              (
                Icons.verified_user_outlined,
                'Har dawai verified pharmacist check karta hai'
              ),
              (
                Icons.lock_outline,
                'Aap ka nuskha aur number pharmacy se chhupa rehta hai'
              ),
              (Icons.payments_outlined, 'Dawai milne par cash dein'),
            ]),
          const SizedBox(height: 12),
          if (_sentTo == null) ...[
            if (askServer) ...[
              TextField(
                controller: _server,
                keyboardType: TextInputType.url,
                decoration: const InputDecoration(
                    labelText: 'Server ka address',
                    hintText: 'jaise abc.trycloudflare.com',
                    helperText: 'Jo address aap ko bheja gaya'),
              ),
              const SizedBox(height: 12),
            ],
            TextField(
              controller: _phone,
              keyboardType: TextInputType.phone,
              onChanged: (_) => setState(() {}),
              decoration: InputDecoration(
                  labelText: 'Mobile number',
                  hintText: '03xx xxxxxxx',
                  helperText: phoneCounter(_phone.text)),
            ),
            const SizedBox(height: 16),
            FilledButton(
                onPressed: _busy ? null : _send,
                child: const Text('Aage')),
            const SizedBox(height: 10),
            Text('Naye hain? Number likh kar "Aage" dabayein, wahan naya account ban jayega.',
                textAlign: TextAlign.center,
                style: t.bodySmall!.copyWith(color: Colors.black54)),
          ] else if (_usesPassword && _creating) ...[
            Text('Naya account: $_sentTo', style: t.bodyLarge),
            const SizedBox(height: 4),
            Text('Apna naam aur apni marzi ka password likhein. Agle qadam par baqi form (pata, CNIC, numbers) bharein.',
                style: t.bodySmall!.copyWith(color: Colors.black54)),
            const SizedBox(height: 12),
            TextField(
              controller: _name,
              textCapitalization: TextCapitalization.words,
              decoration: const InputDecoration(labelText: 'Aap ka poora naam'),
            ),
            const SizedBox(height: 12),
            TextField(
              controller: _code,
              obscureText: _hide,
              autocorrect: false,
              enableSuggestions: false,
              decoration: InputDecoration(
                  labelText: 'Naya password',
                  helperText: 'Kam az kam 6 harf/hindsay, apna mobile number nahi',
                  suffixIcon: IconButton(
                      tooltip: _hide ? 'Password dikhayein' : 'Password chhupayein',
                      icon: Icon(_hide ? Icons.visibility : Icons.visibility_off),
                      onPressed: () => setState(() => _hide = !_hide))),
            ),
            const SizedBox(height: 12),
            TextField(
              controller: _pw2,
              obscureText: _hide,
              autocorrect: false,
              enableSuggestions: false,
              onSubmitted: (_) => _busy ? null : _create(),
              decoration: const InputDecoration(labelText: 'Password dobara'),
            ),
            const SizedBox(height: 8),
            FilledButton(
                onPressed: _busy ? null : _create,
                child: const Text('Account banayein')),
            TextButton(
                onPressed: _busy
                    ? null
                    : () => setState(() {
                          _creating = false;
                          _code.clear();
                          _pw2.clear();
                        }),
                child: const Text('Pehle se account hai? Login')),
          ] else if (_usesPassword) ...[
            Text('$_sentTo ka password likhein.', style: t.bodyLarge),
            const SizedBox(height: 12),
            TextField(
              controller: _code,
              obscureText: _hide,
              autocorrect: false,
              enableSuggestions: false,
              onSubmitted: (_) => _busy ? null : _verify(),
              decoration: InputDecoration(
                  labelText: 'Password',
                  helperText:
                      'Password nahi hai ya bhool gaye? SAB KUCH office se naya password lein.',
                  helperMaxLines: 2,
                  suffixIcon: IconButton(
                      tooltip: _hide ? 'Password dikhayein' : 'Password chhupayein',
                      icon: Icon(_hide ? Icons.visibility : Icons.visibility_off),
                      onPressed: () => setState(() => _hide = !_hide))),
            ),
            const SizedBox(height: 8),
            FilledButton(
                onPressed: _busy ? null : _verify, child: const Text('Login')),
            OutlinedButton(
                onPressed: _busy
                    ? null
                    : () => setState(() {
                          _creating = true;
                          _code.clear();
                          _error = null;
                        }),
                child: const Text('Pehli dafa? Naya account banayein')),
            TextButton(
                onPressed: _busy ? null : () => setState(() => _sentTo = null),
                child: const Text('Number badlein')),
          ] else ...[
            Text('$_sentTo par 6 hindson ka code bheja gaya hai.',
                style: t.bodyLarge),
            const SizedBox(height: 4),
            Text(
                'Yeh code kisi ko na batayein. SAB KUCH kabhi phone kar ke code nahi maangta.',
                style: t.bodySmall!.copyWith(color: Colors.black54)),
            const SizedBox(height: 12),
            TextField(
              controller: _code,
              keyboardType: TextInputType.number,
              maxLength: 6,
              decoration: InputDecoration(
                  labelText: 'SMS code',
                  helperText:
                      demoMode ? 'Demo: koi bhi 6 hindsay likhein' : null),
            ),
            const SizedBox(height: 8),
            FilledButton(
                onPressed: _busy ? null : _verify, child: const Text('Login')),
            ResendCodeButton(
                key: ValueKey(_sends), waitSec: _wait, onResend: _send),
            TextButton(
                onPressed: _busy ? null : () => setState(() => _sentTo = null),
                child: const Text('Number badlein')),
          ],
          // Website / app: the same sign-up works on the computer link (/customer/) and in the APK.
          if (_error != null)
            Padding(
              padding: const EdgeInsets.only(top: 12),
              child: Text(_error!,
                  style: TextStyle(color: Theme.of(context).colorScheme.error)),
            ),
        ]),
      ),
    );
  }
}
