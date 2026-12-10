import 'package:flutter/material.dart';
import 'package:flutter_core/flutter_core.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../app/config.dart';
import '../../../app/providers.dart';

/// Phone number -> 6-digit SMS code -> logged in.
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
                'Pehle "Server ka address" likhein: computer par WIFI-START.bat ki window mein bade harfon mein likha hai.');
          if (!await serverReachable(normaliseServer(typed))) {
            throw Exception(
                '"$typed" par server nahi mila. Computer par WIFI-START.bat chal raha ho, phone usi Wi-Fi par ho, '
                'aur address wohi likhein jo computer ki window mein hai.');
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
          _wait = sent.resendAfterSec;
          _sends++;
          _code.clear();
        });
      });

  Future<void> _verify() => _run(() async {
        final t = await ref
            .read(authRepositoryProvider)
            .verifyOtp(_sentTo!, _code.text.trim());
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
                    hintText: 'jaise 192.168.1.7',
                    helperText: 'Computer ki WIFI-START window mein likha hai'),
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
                child: const Text('Code bhejein')),
            const SizedBox(height: 10),
            Text('Naye hain? Bas number likhein, account khud ban jayega.',
                textAlign: TextAlign.center,
                style: t.bodySmall!.copyWith(color: Colors.black54)),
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
