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
  bool _creating = false; // "Naya account banayein" view (password mode)
  final _name = TextEditingController();
  final _pw2 = TextEditingController();

  RiderAuth get _auth => RiderAuth(ref.read(apiClientProvider));

  @override
  void initState() {
    super.initState();
    // Test pages only: opened from the "Test accounts" page as ...?test=03000002003, log in by itself.
    final p = takeTestLaunchPhone();
    if (p != null && !demoMode) {
      _phone.text = p;
      WidgetsBinding.instance.addPostFrameCallback((_) => _autoTestLogin());
    }
  }

  Future<void> _autoTestLogin() async {
    // Only a test account on a test server logs in by itself; on a live server the link just fills the number.
    if (!await isTestAccount(apiBase, _phone.text.trim())) return;
    await _send();
    if (!mounted || _sentTo == null) return;
    final s = await testLoginSecret(apiBase, _sentTo!, usesPassword: _usesPassword);
    if (!mounted || s == null) return;
    _code.text = s;
    if (_usesPassword) {
      await _login();
    } else {
      await _verifyCode();
    }
  }

  Future<void> _verifyCode() => _run(() async {
        final t = await _auth.verifyOtp(_sentTo!, _code.text.trim());
        await ref
            .read(sessionProvider.notifier)
            .signIn(t.access, _sentTo!, refreshToken: t.refresh);
      });

  Future<void> _send() => _run(() async {
        if (askServer) {
          final typed = _server.text.trim();
          if (typed.isEmpty)
            throw Exception(
                tx('First enter the "Server address": the one sent to you for testing (on home Wi-Fi: shown in the WIFI-START.bat window).', 'پہلے "سرور کا ایڈریس" لکھیں: جو آپ کو ٹیسٹ کے لیے بھیجا گیا (گھر کے وائی فائی پر: WIFI-START.bat کی ونڈو میں)۔'));
          if (!await serverReachable(normaliseServer(typed))) {
            throw Exception(
                tx('No server found at "$typed". Check the address again (the one sent to you). The server may be off: ask the person running the test.', '"$typed" پر سرور نہیں ملا۔ ایڈریس دوبارہ چیک کریں (جو آپ کو بھیجا گیا)۔ سرور بند ہو سکتا ہے: ٹیسٹ چلانے والے سے پوچھیں۔'));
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
          _creating = false;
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

  Future<void> _create() => _run(() async {
        if (_name.text.trim().length < 3) {
          throw Exception(tx('Write your full name (at least 3 letters).', 'اپنا پورا نام لکھیں (کم سے کم 3 حرف)۔'));
        }
        if (_code.text.length < 6) {
          throw Exception(tx('Make the password at least 6 characters.', 'پاس ورڈ کم سے کم 6 حرف کا رکھیں۔'));
        }
        if (_code.text != _pw2.text) {
          throw Exception(tx('The two passwords do not match. Write them again.', 'دونوں پاس ورڈ ایک جیسے نہیں۔ دوبارہ لکھیں۔'));
        }
        final t = await _auth.signup(_sentTo!, _code.text, _name.text.trim());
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
          // Language switch at the top: English is the default, Urdu turns the whole app to Urdu.
          const Align(alignment: AlignmentDirectional.centerEnd, child: LangButton(color: Colors.white)),
          const SizedBox(height: 16),
          Text('SAB KUCH',
              style: t.displaySmall!.copyWith(
                  fontWeight: FontWeight.w900, color: SkColors.brand)),
          Text(tx('Rider', 'رائیڈر'),
              style: t.headlineSmall!
                  .copyWith(color: Colors.white, fontWeight: FontWeight.w700)),
          const SizedBox(height: 20),
          if (_sentTo == null)
            SkTrustPoints(dark: true, points: [
              (
                Icons.two_wheeler,
                tx('Nearby orders, earnings from every delivery go straight to your wallet', 'قریب کے آرڈر، ہر ڈیلیوری کی کمائی فوراً والٹ میں')
              ),
              (
                Icons.timer_outlined,
                tx('A timer at every step: clearly shows when to arrive', 'ہر قدم پر ٹائمر: کب پہنچنا ہے صاف لکھا')
              ),
              (Icons.lock_outline, tx("The customer's code only at the door", 'کسٹمر کا کوڈ صرف دروازے پر')),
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
                          decoration: InputDecoration(
                              labelText: tx('Server address', 'سرور کا ایڈریس'),
                              hintText: tx('e.g. abc.trycloudflare.com', 'جیسے abc.trycloudflare.com'),
                              helperText:
                                  tx('The address sent to you', 'جو ایڈریس آپ کو بھیجا گیا')),
                        ),
                        const SizedBox(height: 12),
                      ],
                      TextField(
                        controller: _phone,
                        keyboardType: TextInputType.phone,
                        onChanged: (_) => setState(() {}),
                        decoration: InputDecoration(
                            labelText: tx('Mobile number', 'موبائل نمبر'),
                            helperText: phoneCounter(_phone.text)),
                      ),
                      const SizedBox(height: 14),
                      FilledButton(
                        onPressed: _busy ? null : _send,
                        child: Text(tx('Next', 'آگے')),
                      ),
                    ] else if (_usesPassword && _creating) ...[
                      Text(tx('New rider account for $_sentTo', '$_sentTo پر نیا رائیڈر اکاؤنٹ')),
                      const SizedBox(height: 10),
                      TextField(
                        controller: _name,
                        textCapitalization: TextCapitalization.words,
                        decoration: InputDecoration(
                            labelText: tx('Your full name', 'اپنا پورا نام'),
                            helperText: tx('As written on your ID card', 'جیسا شناختی کارڈ پر لکھا ہے')),
                      ),
                      const SizedBox(height: 10),
                      TextField(
                        controller: _code,
                        obscureText: _hide,
                        autocorrect: false,
                        enableSuggestions: false,
                        decoration: InputDecoration(
                            labelText: tx('New password', 'نیا پاس ورڈ'),
                            helperText:
                                tx('At least 6 characters. Do not put your mobile number in the password.', 'کم سے کم 6 حرف۔ اپنا موبائل نمبر پاس ورڈ میں نہ لکھیں۔'),
                            helperMaxLines: 2,
                            suffixIcon: IconButton(
                                tooltip: _hide
                                    ? tx('Show password', 'پاس ورڈ دکھائیں')
                                    : tx('Hide password', 'پاس ورڈ چھپائیں'),
                                icon: Icon(_hide
                                    ? Icons.visibility
                                    : Icons.visibility_off),
                                onPressed: () =>
                                    setState(() => _hide = !_hide))),
                      ),
                      const SizedBox(height: 10),
                      TextField(
                        controller: _pw2,
                        obscureText: _hide,
                        autocorrect: false,
                        enableSuggestions: false,
                        decoration: InputDecoration(
                            labelText: tx('Password again', 'پاس ورڈ دوبارہ')),
                      ),
                      const SizedBox(height: 8),
                      Text(
                          tx('After the account, fill in the rider form (ID card, bike, bank). Work starts after the SAB KUCH office approves.', 'اکاؤنٹ کے بعد رائیڈر کا فارم بھریں (شناختی کارڈ، بائیک، بینک)۔ SAB KUCH آفس کی منظوری کے بعد کام شروع ہو گا۔'),
                          style: t.bodySmall),
                      const SizedBox(height: 8),
                      FilledButton(
                        onPressed: _busy ? null : _create,
                        child: Text(tx('Create account', 'اکاؤنٹ بنائیں')),
                      ),
                      TextButton(
                        onPressed: _busy
                            ? null
                            : () => setState(() {
                                  _creating = false;
                                  _code.clear();
                                  _pw2.clear();
                                }),
                        child: Text(tx('I already have an account', 'میرا اکاؤنٹ پہلے سے ہے')),
                      ),
                    ] else if (_usesPassword) ...[
                      Text(tx('Enter the password for $_sentTo.', '$_sentTo کا پاس ورڈ لکھیں۔')),
                      const SizedBox(height: 10),
                      TextField(
                        controller: _code,
                        obscureText: _hide,
                        autocorrect: false,
                        enableSuggestions: false,
                        onSubmitted: (_) => _busy ? null : _login(),
                        decoration: InputDecoration(
                            labelText: tx('Password', 'پاس ورڈ'),
                            helperText:
                                tx('No password or forgot it? Get a new password from the SAB KUCH office.', 'پاس ورڈ نہیں ہے یا بھول گئے؟ SAB KUCH آفس سے نیا پاس ورڈ لیں۔'),
                            helperMaxLines: 2,
                            suffixIcon: IconButton(
                                tooltip: _hide
                                    ? tx('Show password', 'پاس ورڈ دکھائیں')
                                    : tx('Hide password', 'پاس ورڈ چھپائیں'),
                                icon: Icon(_hide
                                    ? Icons.visibility
                                    : Icons.visibility_off),
                                onPressed: () =>
                                    setState(() => _hide = !_hide))),
                      ),
                      const SizedBox(height: 8),
                      FilledButton(
                        onPressed: _busy ? null : _login,
                        child: Text(tx('Log in', 'لاگ اِن')),
                      ),
                      TextButton(
                        onPressed: _busy
                            ? null
                            : () => setState(() {
                                  _creating = true;
                                  _code.clear();
                                }),
                        child: Text(tx('First time? Create a new account', 'پہلی دفعہ؟ نیا اکاؤنٹ بنائیں')),
                      ),
                      TextButton(
                        onPressed:
                            _busy ? null : () => setState(() => _sentTo = null),
                        child: Text(tx('Change number', 'نمبر بدلیں')),
                      ),
                    ] else ...[
                      Text(tx('A code was sent to $_sentTo.', '$_sentTo پر کوڈ بھیجا گیا۔')),
                      const SizedBox(height: 10),
                      TextField(
                        controller: _code,
                        keyboardType: TextInputType.number,
                        maxLength: 6,
                        decoration: InputDecoration(
                            labelText: tx('SMS code', 'SMS کوڈ'),
                            helperText:
                                demoMode ? tx('Demo: any 6 digits', 'ڈیمو: کوئی بھی 6 ہندسے') : null),
                      ),
                      FilledButton(
                        onPressed: _busy
                            ? null
                            : _verifyCode,
                        child: Text(tx('Log in', 'لاگ اِن')),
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
