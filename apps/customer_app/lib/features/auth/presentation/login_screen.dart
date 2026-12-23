import 'package:flutter/material.dart';
import 'package:flutter_core/flutter_core.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../app/config.dart';
import '../../../app/providers.dart';
import '../../../app/theme.dart';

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

  @override
  void initState() {
    super.initState();
    // Test pages only: opened from the "Test accounts" page as ...?test=03000001003, log in by itself.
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
    await _verify();
  }

  Future<void> _send() => _run(() async {
        if (askServer) {
          final typed = _server.text.trim();
          if (typed.isEmpty)
            throw Exception(
                tx('First enter the "Server address" you were sent for testing (on home Wi-Fi: in the WIFI-START.bat window).', 'پہلے "سرور کا ایڈریس" لکھیں: جو آپ کو ٹیسٹ کے لیے بھیجا گیا (گھر کے وائی فائی پر: WIFI-START.bat کی ونڈو میں)۔'));
          if (!await serverReachable(normaliseServer(typed))) {
            throw Exception(
                tx('No server found at "$typed". Check the address you were sent again. The server may be off: ask the person running the test.', '"$typed" پر سرور نہیں ملا۔ ایڈریس دوبارہ چیک کریں (جو آپ کو بھیجا گیا)۔ سرور بند ہو سکتا ہے: ٹیسٹ چلانے والے سے پوچھیں۔'));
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
        if (_name.text.trim().length < 3) throw Exception(tx('Enter your full name.', 'اپنا پورا نام لکھیں۔'));
        if (_code.text.length < 6) throw Exception(tx('Use a password of at least 6 letters/digits.', 'پاس ورڈ کم از کم 6 حروف/ہندسوں کا رکھیں۔'));
        if (_code.text != _pw2.text) throw Exception(tx('Both passwords must match.', 'دونوں پاس ورڈ ایک جیسے لکھیں۔'));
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
          // Language switch at the top: English is the default, Urdu turns the whole app to Urdu.
          Container(
            clipBehavior: Clip.antiAlias,
            decoration: BoxDecoration(
              gradient: SkLook.heroGradient,
              borderRadius: BorderRadius.circular(28),
              boxShadow: const [BoxShadow(color: Color(0x40E8461E), blurRadius: 24, offset: Offset(0, 10))],
            ),
            child: Stack(children: [
              PositionedDirectional(
                end: -40,
                top: -40,
                child: Container(width: 160, height: 160, decoration: BoxDecoration(shape: BoxShape.circle, color: Colors.white.withValues(alpha: .12))),
              ),
              PositionedDirectional(
                start: -30,
                bottom: -60,
                child: Container(width: 130, height: 130, decoration: BoxDecoration(shape: BoxShape.circle, color: Colors.white.withValues(alpha: .08))),
              ),
              Padding(
                padding: const EdgeInsets.fromLTRB(20, 12, 12, 24),
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  // Language switch at the top: English is the default, Urdu turns the whole app to Urdu.
                  const Align(alignment: AlignmentDirectional.centerEnd, child: LangButton(color: Colors.white)),
                  Container(
                    width: 64,
                    height: 64,
                    decoration: BoxDecoration(
                      color: Colors.white,
                      borderRadius: BorderRadius.circular(20),
                      boxShadow: const [BoxShadow(color: Color(0x33000000), blurRadius: 14, offset: Offset(0, 6))],
                    ),
                    child: const Icon(Icons.medical_services_rounded, color: SkColors.brand, size: 34),
                  ),
                  const SizedBox(height: 14),
                  Text('SAB KUCH',
                      style: t.headlineMedium!.copyWith(fontWeight: FontWeight.w800, color: Colors.white, letterSpacing: 1)),
                  Text(tx('Medicine at your door, in Multan', 'دوائی گھر پر، ملتان میں'),
                      style: t.titleSmall!.copyWith(color: Colors.white.withValues(alpha: .9))),
                ]),
              ),
            ]),
          ),
          const SizedBox(height: 24),
          if (_sentTo == null)
            SkTrustPoints(points: [
              (
                Icons.verified_user_outlined,
                tx('A verified pharmacist checks every medicine', 'ہر دوائی تصدیق شدہ فارماسسٹ چیک کرتا ہے')
              ),
              (
                Icons.lock_outline,
                tx('Your prescription and number stay hidden from the pharmacy', 'آپ کا نسخہ اور نمبر فارمیسی سے چھپا رہتا ہے')
              ),
              (Icons.payments_outlined, tx('Pay cash when the medicine arrives', 'دوائی ملنے پر کیش دیں')),
            ]),
          const SizedBox(height: 12),
          if (_sentTo == null) ...[
            if (askServer) ...[
              TextField(
                controller: _server,
                keyboardType: TextInputType.url,
                decoration: InputDecoration(
                    labelText: tx('Server address', 'سرور کا ایڈریس'),
                    hintText: tx('e.g. abc.trycloudflare.com', 'جیسے abc.trycloudflare.com'),
                    helperText: tx('The address you were sent', 'جو ایڈریس آپ کو بھیجا گیا')),
              ),
              const SizedBox(height: 12),
            ],
            TextField(
              controller: _phone,
              keyboardType: TextInputType.phone,
              onChanged: (_) => setState(() {}),
              decoration: InputDecoration(
                  labelText: tx('Mobile number', 'موبائل نمبر'),
                  hintText: '03xx xxxxxxx',
                  helperText: phoneCounter(_phone.text)),
            ),
            const SizedBox(height: 16),
            FilledButton(
                onPressed: _busy ? null : _send,
                child: Text(tx('Next', 'آگے'))),
            const SizedBox(height: 10),
            Text(tx('New here? Enter your number and tap "Next" to create a new account.', 'نئے ہیں؟ نمبر لکھ کر "آگے" دبائیں، وہاں نیا اکاؤنٹ بن جائے گا۔'),
                textAlign: TextAlign.center,
                style: t.bodySmall!.copyWith(color: Colors.black54)),
          ] else if (_usesPassword && _creating) ...[
            Text(tx('New account: $_sentTo', 'نیا اکاؤنٹ: $_sentTo'), style: t.bodyLarge),
            const SizedBox(height: 4),
            Text(tx('Enter your name and a password of your choice. Fill the rest of the form (address, CNIC, numbers) in the next step.', 'اپنا نام اور اپنی مرضی کا پاس ورڈ لکھیں۔ اگلے قدم پر باقی فارم (پتہ، شناختی کارڈ، نمبر) بھریں۔'),
                style: t.bodySmall!.copyWith(color: Colors.black54)),
            const SizedBox(height: 12),
            TextField(
              controller: _name,
              textCapitalization: TextCapitalization.words,
              decoration: InputDecoration(labelText: tx('Your full name', 'آپ کا پورا نام')),
            ),
            const SizedBox(height: 12),
            TextField(
              controller: _code,
              obscureText: _hide,
              autocorrect: false,
              enableSuggestions: false,
              decoration: InputDecoration(
                  labelText: tx('New password', 'نیا پاس ورڈ'),
                  helperText: tx('At least 6 letters/digits, not your mobile number', 'کم از کم 6 حروف/ہندسے، اپنا موبائل نمبر نہیں'),
                  suffixIcon: IconButton(
                      tooltip: _hide ? tx('Show password', 'پاس ورڈ دکھائیں') : tx('Hide password', 'پاس ورڈ چھپائیں'),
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
              decoration: InputDecoration(labelText: tx('Password again', 'پاس ورڈ دوبارہ')),
            ),
            const SizedBox(height: 8),
            FilledButton(
                onPressed: _busy ? null : _create,
                child: Text(tx('Create account', 'اکاؤنٹ بنائیں'))),
            TextButton(
                onPressed: _busy
                    ? null
                    : () => setState(() {
                          _creating = false;
                          _code.clear();
                          _pw2.clear();
                        }),
                child: Text(tx('Already have an account? Log in', 'پہلے سے اکاؤنٹ ہے؟ لاگ اِن'))),
          ] else if (_usesPassword) ...[
            Text(tx('Enter the password for $_sentTo.', '$_sentTo کا پاس ورڈ لکھیں۔'), style: t.bodyLarge),
            const SizedBox(height: 12),
            TextField(
              controller: _code,
              obscureText: _hide,
              autocorrect: false,
              enableSuggestions: false,
              onSubmitted: (_) => _busy ? null : _verify(),
              decoration: InputDecoration(
                  labelText: tx('Password', 'پاس ورڈ'),
                  helperText:
                      tx('No password or forgot it? Get a new password from the SAB KUCH office.', 'پاس ورڈ نہیں ہے یا بھول گئے؟ SAB KUCH آفس سے نیا پاس ورڈ لیں۔'),
                  helperMaxLines: 2,
                  suffixIcon: IconButton(
                      tooltip: _hide ? tx('Show password', 'پاس ورڈ دکھائیں') : tx('Hide password', 'پاس ورڈ چھپائیں'),
                      icon: Icon(_hide ? Icons.visibility : Icons.visibility_off),
                      onPressed: () => setState(() => _hide = !_hide))),
            ),
            const SizedBox(height: 8),
            FilledButton(
                onPressed: _busy ? null : _verify, child: Text(tx('Log in', 'لاگ اِن'))),
            OutlinedButton(
                onPressed: _busy
                    ? null
                    : () => setState(() {
                          _creating = true;
                          _code.clear();
                          _error = null;
                        }),
                child: Text(tx('First time? Create a new account', 'پہلی دفعہ؟ نیا اکاؤنٹ بنائیں'))),
            TextButton(
                onPressed: _busy ? null : () => setState(() => _sentTo = null),
                child: Text(tx('Change number', 'نمبر بدلیں'))),
          ] else ...[
            Text(tx('A 6-digit code has been sent to $_sentTo.', '$_sentTo پر 6 ہندسوں کا کوڈ بھیجا گیا ہے۔'),
                style: t.bodyLarge),
            const SizedBox(height: 4),
            Text(
                tx('Do not share this code with anyone. SAB KUCH never calls to ask for the code.', 'یہ کوڈ کسی کو نہ بتائیں۔ SAB KUCH کبھی فون کر کے کوڈ نہیں مانگتا۔'),
                style: t.bodySmall!.copyWith(color: Colors.black54)),
            const SizedBox(height: 12),
            TextField(
              controller: _code,
              keyboardType: TextInputType.number,
              maxLength: 6,
              decoration: InputDecoration(
                  labelText: tx('SMS code', 'SMS کوڈ'),
                  helperText:
                      demoMode ? tx('Demo: enter any 6 digits', 'ڈیمو: کوئی بھی 6 ہندسے لکھیں') : null),
            ),
            const SizedBox(height: 8),
            FilledButton(
                onPressed: _busy ? null : _verify, child: Text(tx('Log in', 'لاگ اِن'))),
            ResendCodeButton(
                key: ValueKey(_sends), waitSec: _wait, onResend: _send),
            TextButton(
                onPressed: _busy ? null : () => setState(() => _sentTo = null),
                child: Text(tx('Change number', 'نمبر بدلیں'))),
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
