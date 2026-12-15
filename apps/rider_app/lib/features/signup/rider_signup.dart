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
    if (_name.text.trim().length < 3) return setState(() => _error = tx('Write your full name (as on your CNIC).', 'اپنا پورا نام لکھیں (شناختی کارڈ والا)۔'));
    if (cnic.length != 13) return setState(() => _error = tx('Write the 13 digits of your CNIC.', 'شناختی کارڈ کے 13 ہندسے لکھیں۔'));
    if (_vehicle != 'bicycle' && _bike.text.trim().length < 3) return setState(() => _error = tx('Write the bike/car number.', 'بائیک/گاڑی کا نمبر لکھیں۔'));
    final accNo = _accNo.text.replaceAll(RegExp(r'[\s-]'), '');
    final hasBank = accNo.isNotEmpty || _accTitle.text.trim().isNotEmpty;
    if (hasBank) {
      if (_accTitle.text.trim().length < 3) return setState(() => _error = tx('Write the name on the account (account title).', 'اکاؤنٹ کس نام پر ہے (اکاؤنٹ ٹائٹل) لکھیں۔'));
      if (accNo.length < 10) return setState(() => _error = tx('Write the full account / mobile wallet number.', 'اکاؤنٹ / موبائل والٹ نمبر پورا لکھیں۔'));
      if (_method == 'bank' && _bankName.text.trim().length < 2) return setState(() => _error = tx('Write the bank name.', 'بینک کا نام لکھیں۔'));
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
        title: Text(tx('Become a rider', 'رائیڈر بنیں')),
        actions: [const LangButton(compact: true), TextButton(onPressed: () => ref.read(sessionProvider.notifier).signOut(), child: Text(tx('Log out', 'لاگ آؤٹ')))],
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
                        title: Text(tx('Your last application was not approved', 'پچھلی درخواست منظور نہیں ہوئی')),
                        subtitle: Text(tx("Reason: ${k?.note ?? '-'}\nPlease fix it and send again.", "وجہ: ${k?.note ?? '-'}\nٹھیک کر کے دوبارہ بھیجیں۔")),
                      ),
                    ),
                  Text(tx('Earn by delivering with SAB KUCH', 'SAB KUCH کے ساتھ ڈیلیوری کر کے کمائیں'), style: t.titleMedium!.copyWith(fontWeight: FontWeight.w800)),
                  const SizedBox(height: 4),
                  Text(tx('Fill in the form. The admin will check and approve it, then you can go online and take orders.', 'فارم بھریں۔ ایڈمن چیک کر کے منظور کرے گا، پھر آپ آن لائن ہو کر آرڈر لے سکیں گے۔'),
                      style: t.bodyMedium!.copyWith(color: Colors.black54)),
                  const SizedBox(height: 16),
                  TextField(controller: _name, textCapitalization: TextCapitalization.words,
                      decoration: InputDecoration(labelText: tx('Full name (as on CNIC) *', 'پورا نام (شناختی کارڈ والا) *'), prefixIcon: Icon(Icons.person_outline))),
                  const SizedBox(height: 12),
                  TextField(controller: _cnic, keyboardType: TextInputType.number,
                      decoration: InputDecoration(labelText: tx('CNIC number *', 'شناختی کارڈ نمبر *'), hintText: '36302-1234567-1', prefixIcon: Icon(Icons.badge_outlined))),
                  const SizedBox(height: 12),
                  TextField(controller: _father, textCapitalization: TextCapitalization.words,
                      decoration: InputDecoration(labelText: tx("Father's name", 'والد کا نام'), prefixIcon: Icon(Icons.family_restroom))),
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
                                helpText: tx('CNIC valid until (expiry)', 'شناختی کارڈ کب تک ہے (ایکسپائری)'));
                            if (d != null) setState(() => _cnicExpiry = d);
                          },
                    child: InputDecorator(
                      decoration: InputDecoration(labelText: tx('CNIC expiry date', 'شناختی کارڈ کی ایکسپائری تاریخ'), prefixIcon: Icon(Icons.event)),
                      child: Text(_cnicExpiry == null
                          ? tx('Choose', 'چنیں')
                          : '${_cnicExpiry!.day}-${_cnicExpiry!.month}-${_cnicExpiry!.year}'),
                    ),
                  ),
                  const SizedBox(height: 12),
                  TextField(controller: _whatsapp, keyboardType: TextInputType.phone,
                      decoration: InputDecoration(labelText: tx('WhatsApp number (if different)', 'واٹس ایپ نمبر (اگر الگ ہے)'), hintText: '03xx xxxxxxx', prefixIcon: Icon(Icons.chat_outlined))),
                  const SizedBox(height: 12),
                  Wrap(spacing: 8, crossAxisAlignment: WrapCrossAlignment.center, children: [
                    Text(tx('Vehicle:', 'سواری:')),
                    for (final (v, l) in [('motorbike', tx('Motorbike', 'موٹر بائیک')), ('bicycle', tx('Bicycle', 'سائیکل')), ('car', tx('Car', 'گاڑی'))])
                      ChoiceChip(label: Text(l), selected: _vehicle == v, onSelected: (_) => setState(() => _vehicle = v)),
                  ]),
                  const SizedBox(height: 12),
                  TextField(controller: _bike, textCapitalization: TextCapitalization.characters,
                      decoration: InputDecoration(labelText: tx('Bike / car number', 'بائیک / گاڑی نمبر'), hintText: 'MNM-22-1187', prefixIcon: Icon(Icons.two_wheeler))),
                  const SizedBox(height: 12),
                  TextField(controller: _license,
                      decoration: InputDecoration(labelText: tx('Driving license number', 'ڈرائیونگ لائسنس نمبر'), prefixIcon: Icon(Icons.credit_card))),
                  const SizedBox(height: 12),
                  TextField(controller: _emergency, keyboardType: TextInputType.phone,
                      decoration: InputDecoration(labelText: tx('Family number (emergency)', 'گھر والوں کا نمبر (ایمرجنسی)'), hintText: '03xx xxxxxxx', prefixIcon: Icon(Icons.call_outlined))),
                  const SizedBox(height: 16),
                  Text(tx('Where your earnings go (account)', 'کمائی کہاں آئے (اکاؤنٹ)'), style: t.titleSmall!.copyWith(fontWeight: FontWeight.w700)),
                  Text(tx('An account in your own name. To change it later, contact the SAB KUCH office. Only the office sees the full number.', 'اپنے نام کا اکاؤنٹ۔ بعد میں بدلنا ہو تو SAB KUCH آفس سے رابطہ کریں۔ پورا نمبر صرف آفس کو دکھتا ہے۔'),
                      style: t.bodySmall!.copyWith(color: Colors.black54)),
                  const SizedBox(height: 6),
                  Wrap(spacing: 8, children: [
                    for (final (v, l) in [('easypaisa', tx('Easypaisa', 'ایزی پیسہ')), ('jazzcash', tx('JazzCash', 'جاز کیش')), ('bank', tx('Bank', 'بینک')), ('raast', tx('Raast', 'راست'))])
                      ChoiceChip(label: Text(l), selected: _method == v, onSelected: (_) => setState(() => _method = v)),
                  ]),
                  if (_method == 'bank') ...[
                    const SizedBox(height: 12),
                    TextField(controller: _bankName, textCapitalization: TextCapitalization.words,
                        decoration: InputDecoration(labelText: tx('Bank name', 'بینک کا نام'), hintText: 'HBL, Meezan, UBL...', prefixIcon: Icon(Icons.account_balance))),
                  ],
                  const SizedBox(height: 12),
                  TextField(controller: _accTitle, textCapitalization: TextCapitalization.words,
                      decoration: InputDecoration(labelText: tx('Account title (name on the account)', 'اکاؤنٹ کس نام پر ہے'), prefixIcon: Icon(Icons.person_pin_outlined))),
                  const SizedBox(height: 12),
                  TextField(controller: _accNo, keyboardType: _method == 'bank' ? TextInputType.text : TextInputType.number,
                      decoration: InputDecoration(
                          labelText: _method == 'bank' ? tx('Account number or IBAN', 'اکاؤنٹ نمبر یا IBAN') : tx('Account / mobile number', 'اکاؤنٹ / موبائل نمبر'),
                          prefixIcon: const Icon(Icons.numbers))),
                  const SizedBox(height: 16),
                  Text(tx('Document photos (CNIC front/back, license)', 'کاغذات کی تصویریں (شناختی کارڈ آگے/پیچھے، لائسنس)'), style: t.titleSmall!.copyWith(fontWeight: FontWeight.w700)),
                  const SizedBox(height: 6),
                  Wrap(spacing: 8, runSpacing: 8, children: [
                    for (var i = 0; i < _docs.length; i++)
                      InputChip(label: Text(tx('Photo ${i + 1}', 'تصویر ${i + 1}')), onDeleted: () => setState(() => _docs.removeAt(i))),
                    if (_docs.length < 4)
                      ActionChip(avatar: const Icon(Icons.add_a_photo_outlined, size: 18), label: Text(tx('Add photo', 'تصویر لگائیں')), onPressed: _busy ? null : _addDoc),
                  ]),
                  if (_error != null)
                    Padding(padding: const EdgeInsets.only(top: 10), child: Text(_error!, style: TextStyle(color: Theme.of(context).colorScheme.error))),
                  const SizedBox(height: 16),
                  FilledButton(
                    onPressed: _busy ? null : _submit,
                    child: _busy
                        ? const SizedBox(width: 22, height: 22, child: CircularProgressIndicator(strokeWidth: 2.5, color: Colors.white))
                        : Text(tx('Send application', 'درخواست بھیجیں')),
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
          Text(tx('Application submitted', 'درخواست جمع ہو گئی'), textAlign: TextAlign.center, style: t.titleLarge!.copyWith(fontWeight: FontWeight.w800)),
          const SizedBox(height: 8),
          Text(tx('The admin is checking your documents. This screen will change by itself once approved.', 'ایڈمن آپ کے کاغذات چیک کر رہا ہے۔ منظوری ہوتے ہی یہ اسکرین خود بدل جائے گی۔'),
              textAlign: TextAlign.center, style: TextStyle(color: Colors.black54)),
          const SizedBox(height: 24),
          OutlinedButton.icon(onPressed: () => ref.invalidate(riderKycProvider), icon: const Icon(Icons.refresh), label: Text(tx('Check again', 'دوبارہ چیک کریں'))),
        ]),
      );
}
