import 'dart:typed_data';

import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_core/flutter_core.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:image_picker/image_picker.dart';

import '../../app/config.dart';
import '../../app/providers.dart';

/// Rider application state from GET /me.
///   none = never applied (show the form), pending = waiting for admin,
///   rejected = show the reason + the form again, approved = go to work.
enum KycStatus { none, pending, rejected, approved }

class RiderKyc {
  const RiderKyc(this.status, {this.note, this.name});
  final KycStatus status;
  final String? note, name;
}

final riderKycProvider = FutureProvider<RiderKyc?>((ref) async {
  if (ref.watch(sessionProvider) == null) return null;
  if (demoMode) return const RiderKyc(KycStatus.approved, name: 'Bilal');
  // A decision from the admin arrives live; re-read /me when it does.
  final sock = ref.watch(socketProvider)?.socket;
  void onDecision(dynamic _) => ref.invalidateSelf();
  sock?.on('kyc.decision', onDecision);
  ref.onDispose(() => sock?.off('kyc.decision', onDecision));
  final me = (await ref.watch(apiClientProvider).dio.get('/me')).data as Map;
  final r = me['rider'] as Map?;
  final status = switch (r?['kyc_status']) {
    'approved' => KycStatus.approved,
    'pending' => KycStatus.pending,
    'rejected' => KycStatus.rejected,
    _ => KycStatus.none,
  };
  return RiderKyc(status, note: r?['kyc_note'] as String?, name: me['full_name'] as String?);
});

/// Sign-up form for new riders, and the "waiting for approval" screen.
class RiderSignupScreen extends ConsumerStatefulWidget {
  const RiderSignupScreen({super.key});
  @override
  ConsumerState<RiderSignupScreen> createState() => _RiderSignupScreenState();
}

class _RiderSignupScreenState extends ConsumerState<RiderSignupScreen> {
  final _name = TextEditingController();
  final _cnic = TextEditingController();
  final _bike = TextEditingController();
  final _license = TextEditingController();
  final _emergency = TextEditingController();
  final _father = TextEditingController();
  final _whatsapp = TextEditingController();
  final _bankName = TextEditingController();
  final _accTitle = TextEditingController();
  final _accNo = TextEditingController();
  String _method = 'easypaisa'; // where earnings are paid
  DateTime? _cnicExpiry;
  String _vehicle = 'motorbike';
  final _docs = <(String, Uint8List, String)>[];
  bool _busy = false;
  String? _error;

  Future<void> _addDoc() async {
    final f = await ImagePicker().pickImage(source: ImageSource.gallery, imageQuality: 80, maxWidth: 1800);
    if (f == null) return;
    final b = await f.readAsBytes();
    setState(() => _docs.add((f.name, b, f.mimeType ?? 'image/jpeg')));
  }

  Future<void> _submit() async {
    final cnic = _cnic.text.replaceAll(RegExp(r'\D'), '');
    if (_name.text.trim().length < 3) return setState(() => _error = 'Apna poora naam likhein (CNIC wala).');
    if (cnic.length != 13) return setState(() => _error = 'CNIC ke 13 hindsay likhein.');
    if (_vehicle != 'bicycle' && _bike.text.trim().length < 3) return setState(() => _error = 'Bike/gaari ka number likhein.');
    final accNo = _accNo.text.replaceAll(RegExp(r'[\s-]'), '');
    final hasBank = accNo.isNotEmpty || _accTitle.text.trim().isNotEmpty;
    if (hasBank) {
      if (_accTitle.text.trim().length < 3) return setState(() => _error = 'Account kis naam par hai (account title) likhein.');
      if (accNo.length < 10) return setState(() => _error = 'Account / mobile wallet number poora likhein.');
      if (_method == 'bank' && _bankName.text.trim().length < 2) return setState(() => _error = 'Bank ka naam likhein.');
    }
    final exp = _cnicExpiry;
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final form = FormData.fromMap({
        'fullName': _name.text.trim(),
        'cnic': cnic,
        'vehicleType': _vehicle,
        'vehicleRegNo': _bike.text.trim(),
        'drivingLicenseNo': _license.text.trim(),
        'emergencyPhone': _emergency.text.trim(),
        'fatherName': _father.text.trim(),
        'whatsappPhone': _whatsapp.text.trim(),
        if (exp != null)
          'cnicExpiry': '${exp.year}-${exp.month.toString().padLeft(2, '0')}-${exp.day.toString().padLeft(2, '0')}',
        if (hasBank) ...{
          'bankMethod': _method,
          'bankName': _method == 'bank' ? _bankName.text.trim() : '',
          'accountTitle': _accTitle.text.trim(),
          'accountNumber': accNo,
        },
        'docs': [for (final d in _docs) MultipartFile.fromBytes(d.$2, filename: d.$1, contentType: DioMediaType.parse(d.$3))],
      });
      final r = (await ref.read(apiClientProvider).dio.post('/register/rider', data: form)).data as Map;
      // New login: the token now carries the rider id.
      final phone = ref.read(sessionProvider)!.phone;
      await ref.read(sessionProvider.notifier).signIn(r['accessToken'] as String, phone, refreshToken: r['refreshToken'] as String?);
      ref.invalidate(riderKycProvider);
    } catch (e) {
      setState(() => _error = friendlyError(e));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final kyc = ref.watch(riderKycProvider);
    final t = Theme.of(context).textTheme;
    final k = kyc.valueOrNull;
    return Scaffold(
      appBar: AppBar(
        title: const Text('Rider banein'),
        actions: [TextButton(onPressed: () => ref.read(sessionProvider.notifier).signOut(), child: const Text('Logout'))],
      ),
      body: kyc.isLoading && k == null
          ? const Center(child: CircularProgressIndicator())
          : k?.status == KycStatus.pending
              ? _waiting(t)
              : ListView(padding: const EdgeInsets.fromLTRB(16, 0, 16, 24), children: [
                  if (k?.status == KycStatus.rejected)
                    Card(
                      color: const Color(0xFFFFF1E8),
                      child: ListTile(
                        leading: const Icon(Icons.info_outline, color: SkColors.brand),
                        title: const Text('Pichli darkhwast manzoor nahi hui'),
                        subtitle: Text('Wajah: ${k?.note ?? '-'}\nTheek kar ke dobara bhejein.'),
                      ),
                    ),
                  Text('SAB KUCH ke sath delivery kar ke kamayein', style: t.titleMedium!.copyWith(fontWeight: FontWeight.w800)),
                  const SizedBox(height: 4),
                  Text('Form bharein. Admin check kar ke manzoor karega, phir aap online ho kar orders le sakenge.',
                      style: t.bodyMedium!.copyWith(color: Colors.black54)),
                  const SizedBox(height: 16),
                  TextField(controller: _name, textCapitalization: TextCapitalization.words,
                      decoration: const InputDecoration(labelText: 'Poora naam (CNIC wala) *', prefixIcon: Icon(Icons.person_outline))),
                  const SizedBox(height: 12),
                  TextField(controller: _cnic, keyboardType: TextInputType.number,
                      decoration: const InputDecoration(labelText: 'CNIC number *', hintText: '36302-1234567-1', prefixIcon: Icon(Icons.badge_outlined))),
                  const SizedBox(height: 12),
                  TextField(controller: _father, textCapitalization: TextCapitalization.words,
                      decoration: const InputDecoration(labelText: 'Walid ka naam', prefixIcon: Icon(Icons.family_restroom))),
                  const SizedBox(height: 12),
                  InkWell(
                    onTap: _busy
                        ? null
                        : () async {
                            final now = DateTime.now();
                            final d = await showDatePicker(
                                context: context,
                                initialDate: _cnicExpiry ?? DateTime(now.year + 5),
                                firstDate: DateTime(now.year - 1),
                                lastDate: DateTime(now.year + 15),
                                helpText: 'CNIC kab tak hai (expiry)');
                            if (d != null) setState(() => _cnicExpiry = d);
                          },
                    child: InputDecorator(
                      decoration: const InputDecoration(labelText: 'CNIC ki expiry tareekh', prefixIcon: Icon(Icons.event)),
                      child: Text(_cnicExpiry == null
                          ? 'Chunein'
                          : '${_cnicExpiry!.day}-${_cnicExpiry!.month}-${_cnicExpiry!.year}'),
                    ),
                  ),
                  const SizedBox(height: 12),
                  TextField(controller: _whatsapp, keyboardType: TextInputType.phone,
                      decoration: const InputDecoration(labelText: 'WhatsApp number (agar alag hai)', hintText: '03xx xxxxxxx', prefixIcon: Icon(Icons.chat_outlined))),
                  const SizedBox(height: 12),
                  Wrap(spacing: 8, crossAxisAlignment: WrapCrossAlignment.center, children: [
                    const Text('Sawari:'),
                    for (final (v, l) in const [('motorbike', 'Motorbike'), ('bicycle', 'Cycle'), ('car', 'Gaari')])
                      ChoiceChip(label: Text(l), selected: _vehicle == v, onSelected: (_) => setState(() => _vehicle = v)),
                  ]),
                  const SizedBox(height: 12),
                  TextField(controller: _bike, textCapitalization: TextCapitalization.characters,
                      decoration: const InputDecoration(labelText: 'Bike / gaari number', hintText: 'MNM-22-1187', prefixIcon: Icon(Icons.two_wheeler))),
                  const SizedBox(height: 12),
                  TextField(controller: _license,
                      decoration: const InputDecoration(labelText: 'Driving license number', prefixIcon: Icon(Icons.credit_card))),
                  const SizedBox(height: 12),
                  TextField(controller: _emergency, keyboardType: TextInputType.phone,
                      decoration: const InputDecoration(labelText: 'Ghar walon ka number (emergency)', hintText: '03xx xxxxxxx', prefixIcon: Icon(Icons.call_outlined))),
                  const SizedBox(height: 16),
                  Text('Kamai kahan aaye (account)', style: t.titleSmall!.copyWith(fontWeight: FontWeight.w700)),
                  Text('Apne naam ka account. Baad mein badalna ho to SAB KUCH office se rabta karein. Poora number sirf office ko dikhta hai.',
                      style: t.bodySmall!.copyWith(color: Colors.black54)),
                  const SizedBox(height: 6),
                  Wrap(spacing: 8, children: [
                    for (final (v, l) in const [('easypaisa', 'Easypaisa'), ('jazzcash', 'JazzCash'), ('bank', 'Bank'), ('raast', 'Raast')])
                      ChoiceChip(label: Text(l), selected: _method == v, onSelected: (_) => setState(() => _method = v)),
                  ]),
                  if (_method == 'bank') ...[
                    const SizedBox(height: 12),
                    TextField(controller: _bankName, textCapitalization: TextCapitalization.words,
                        decoration: const InputDecoration(labelText: 'Bank ka naam', hintText: 'HBL, Meezan, UBL...', prefixIcon: Icon(Icons.account_balance))),
                  ],
                  const SizedBox(height: 12),
                  TextField(controller: _accTitle, textCapitalization: TextCapitalization.words,
                      decoration: const InputDecoration(labelText: 'Account kis naam par hai', prefixIcon: Icon(Icons.person_pin_outlined))),
                  const SizedBox(height: 12),
                  TextField(controller: _accNo, keyboardType: _method == 'bank' ? TextInputType.text : TextInputType.number,
                      decoration: InputDecoration(
                          labelText: _method == 'bank' ? 'Account number ya IBAN' : 'Account / mobile number',
                          prefixIcon: const Icon(Icons.numbers))),
                  const SizedBox(height: 16),
                  Text('Documents ki photos (CNIC aagay/peechay, license)', style: t.titleSmall!.copyWith(fontWeight: FontWeight.w700)),
                  const SizedBox(height: 6),
                  Wrap(spacing: 8, runSpacing: 8, children: [
                    for (var i = 0; i < _docs.length; i++)
                      InputChip(label: Text('Photo ${i + 1}'), onDeleted: () => setState(() => _docs.removeAt(i))),
                    if (_docs.length < 4)
                      ActionChip(avatar: const Icon(Icons.add_a_photo_outlined, size: 18), label: const Text('Photo lagayein'), onPressed: _busy ? null : _addDoc),
                  ]),
                  if (_error != null)
                    Padding(padding: const EdgeInsets.only(top: 10), child: Text(_error!, style: TextStyle(color: Theme.of(context).colorScheme.error))),
                  const SizedBox(height: 16),
                  FilledButton(
                    onPressed: _busy ? null : _submit,
                    child: _busy
                        ? const SizedBox(width: 22, height: 22, child: CircularProgressIndicator(strokeWidth: 2.5, color: Colors.white))
                        : const Text('Darkhwast bhejein'),
                  ),
                ]),
    );
  }

  Widget _waiting(TextTheme t) => RefreshIndicator(
        onRefresh: () => ref.refresh(riderKycProvider.future),
        child: ListView(padding: const EdgeInsets.all(24), children: [
          const SizedBox(height: 40),
          const Icon(Icons.hourglass_top, size: 64, color: SkColors.warn),
          const SizedBox(height: 16),
          Text('Darkhwast jama ho gayi', textAlign: TextAlign.center, style: t.titleLarge!.copyWith(fontWeight: FontWeight.w800)),
          const SizedBox(height: 8),
          const Text('Admin aap ke documents check kar raha hai. Manzoori hotay hi yeh screen khud badal jayegi.',
              textAlign: TextAlign.center, style: TextStyle(color: Colors.black54)),
          const SizedBox(height: 24),
          OutlinedButton.icon(onPressed: () => ref.invalidate(riderKycProvider), icon: const Icon(Icons.refresh), label: const Text('Dobara check karein')),
        ]),
      );
}
