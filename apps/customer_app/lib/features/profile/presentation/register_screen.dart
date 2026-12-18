import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_core/flutter_core.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:latlong2/latlong.dart';

import '../../../app/providers.dart';
import '../../addresses/data/current_location.dart';
import '../../addresses/domain/picked_address.dart';
import '../data/profile_repository.dart';

/// Sign-up form, shown once after the first login (and later from "Mera profile" to edit).
/// Name + home address on the map are required; email and gender are optional.
class RegisterScreen extends ConsumerStatefulWidget {
  const RegisterScreen({super.key});
  @override
  ConsumerState<RegisterScreen> createState() => _RegisterScreenState();
}

class _RegisterScreenState extends ConsumerState<RegisterScreen> {
  final _name = TextEditingController();
  final _email = TextEditingController();
  final _landmark = TextEditingController();
  final _line = TextEditingController();
  String? _gender;
  // Full form (optional for customers): father name, CNIC, all numbers, account for refunds.
  final _father = TextEditingController();
  final _cnic = TextEditingController();
  final _alt = TextEditingController();
  final _whatsapp = TextEditingController();
  final _bankTitle = TextEditingController();
  final _bankNumber = TextEditingController();
  final _bankName = TextEditingController();
  String _bankMethod = 'easypaisa';
  bool _more = false;
  LatLng? _point; // where the house is: from GPS on its own, or moved on the map
  bool _fromGps = false, _locating = false;
  bool _busy = false, _filled = false, _editing = false;
  String? _error;

  void _fillFrom(Me? me) {
    if (_filled || me == null) return;
    _filled = true;
    _editing = me.isRegistered;
    _name.text = me.fullName ?? '';
    _email.text = me.email ?? '';
    _gender = me.gender;
    _father.text = me.fatherName ?? '';
    _alt.text = localPhone(me.altPhone);
    _whatsapp.text = localPhone(me.whatsappPhone);
    _more = me.cnicRequired && !me.hasCnic;
    final a = me.defaultAddress;
    if (a != null) {
      _point = LatLng(a.lat, a.lng);
      _line.text = a.line;
      _landmark.text = a.landmark ?? '';
    } else {
      WidgetsBinding.instance.addPostFrameCallback((_) => _locate()); // new customer: take the phone's location automatically
    }
  }

  Future<void> _locate() async {
    setState(() => _locating = true);
    final here = await currentLocation();
    if (!mounted) return;
    setState(() {
      _locating = false;
      if (here != null && inServiceArea(here)) { // outside Multan: the customer picks the address on the map
        _point = here;
        _fromGps = true;
      }
    });
  }

  Future<void> _openMap() async {
    final picked = await context.push<PickedAddress>('/address',
        extra: _point == null ? null : PickedAddress(point: _point!, text: _line.text.trim().isEmpty ? gpsAddressText : _line.text.trim()));
    if (picked != null) {
      setState(() {
        _point = picked.point;
        _fromGps = false;
        if (!isGpsAddress(picked)) _line.text = picked.text;
      });
    }
  }

  Future<void> _save() async {
    final name = _name.text.trim();
    if (name.length < 3) return setState(() => _error = tx('Enter your full name.', 'اپنا پورا نام لکھیں۔'));
    if (_line.text.trim().length < 5) return setState(() => _error = tx('Write the house no., street and area.', 'گھر نمبر، گلی اور محلہ لکھیں۔'));
    if (_point == null) return setState(() => _error = tx('Your home location is needed: tap "My location" or choose on the map.', 'گھر کی جگہ چاہیے: "میری جگہ" دبائیں یا نقشے پر چنیں۔'));
    final email = _email.text.trim();
    if (email.isNotEmpty && !RegExp(r'^[^@\s]+@[^@\s]+\.[^@\s]+$').hasMatch(email)) {
      return setState(() => _error = tx('The email is not valid. You can leave it empty.', 'ای میل ٹھیک نہیں۔ خالی چھوڑ سکتے ہیں۔'));
    }
    final cnic = _cnic.text.trim();
    final me0 = ref.read(meProvider).valueOrNull;
    if (cnic.isEmpty && (me0?.cnicRequired ?? false) && !(me0?.hasCnic ?? false)) {
      return setState(() {
        _more = true;
        _error = tx('Enter your CNIC number.', 'شناختی کارڈ (CNIC) نمبر لکھیں۔');
      });
    }
    if (cnic.isNotEmpty && cnic.replaceAll('-', '').length != 13) {
      return setState(() => _error = tx('A CNIC has 13 digits (36302-1234567-1).', 'شناختی کارڈ 13 ہندسوں کا ہوتا ہے (36302-1234567-1)۔'));
    }
    final number = _bankNumber.text.trim();
    if (number.isNotEmpty && _bankTitle.text.trim().length < 3) {
      return setState(() => _error = tx('Write the name the account is in.', 'اکاؤنٹ کس نام پر ہے، وہ لکھیں۔'));
    }
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final me = await ref.read(profileRepositoryProvider).save(
            extra: (
              fatherName: _father.text,
              cnic: cnic,
              cnicExpiry: null,
              altPhone: _alt.text,
              whatsappPhone: _whatsapp.text,
              bank: number.isEmpty
                  ? null
                  : (method: _bankMethod, bankName: _bankMethod == 'bank' ? _bankName.text : null, title: _bankTitle.text, number: number),
            ),
            fullName: name,
            email: email,
            gender: _gender,
            address: (line: _line.text.trim(), landmark: _landmark.text.trim(), lat: _point!.latitude, lng: _point!.longitude),
          );
      ref.read(meProvider.notifier).set(me);
      final a = me.defaultAddress;
      if (a != null) ref.read(deliveryAddressProvider.notifier).state = PickedAddress(point: LatLng(a.lat, a.lng), text: a.text);
      if (!mounted) return;
      if (_editing && context.canPop()) {
        context.pop();
      } else {
        context.go('/');
      }
    } catch (e) {
      setState(() => _error = friendlyError(e));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final me = ref.watch(meProvider);
    _fillFrom(me.valueOrNull);
    final t = Theme.of(context).textTheme;
    return Scaffold(
      appBar: AppBar(
        title: Text(_editing ? tx('My profile', 'میرا پروفائل') : tx('Register', 'رجسٹر کریں')),
        automaticallyImplyLeading: _editing,
        actions: [
          const LangButton(compact: true),
          if (!_editing)
            TextButton(onPressed: () => ref.read(sessionProvider.notifier).signOut(), child: Text(tx('Log out', 'لاگ آؤٹ'))),
        ],
      ),
      body: ListView(padding: const EdgeInsets.fromLTRB(16, 0, 16, 24), children: [
        if (!_editing) ...[
          Text(tx('Welcome! Just fill this form once.', 'خوش آمدید! بس ایک دفعہ یہ فارم بھریں۔'), style: t.titleMedium!.copyWith(fontWeight: FontWeight.w700)),
          const SizedBox(height: 4),
          Text(tx('The rider and pharmacy need your name and home address for delivery.', 'آپ کا نام اور گھر کا پتہ رائیڈر اور فارمیسی کو ڈیلیوری کے لیے چاہیے۔'), style: t.bodyMedium!.copyWith(color: Colors.black54)),
          const SizedBox(height: 16),
        ],
        TextField(
          controller: _name, inputFormatters: [LengthLimitingTextInputFormatter(80)],
          textCapitalization: TextCapitalization.words,
          decoration: InputDecoration(labelText: tx('Full name *', 'پورا نام *'), prefixIcon: Icon(Icons.person_outline)),
        ),
        const SizedBox(height: 12),
        TextField(
          controller: _email, inputFormatters: [LengthLimitingTextInputFormatter(120)],
          keyboardType: TextInputType.emailAddress,
          decoration: InputDecoration(labelText: tx('Email (optional)', 'ای میل (ضروری نہیں)'), prefixIcon: Icon(Icons.mail_outline)),
        ),
        const SizedBox(height: 12),
        Wrap(spacing: 8, crossAxisAlignment: WrapCrossAlignment.center, children: [
          Text(tx('Gender:', 'جنس:')),
          for (final (v, l) in [('male', tx('Male', 'مرد')), ('female', tx('Female', 'خاتون')), ('other', tx('Other', 'کوئی اور'))])
            ChoiceChip(label: Text(l), selected: _gender == v, onSelected: (s) => setState(() => _gender = s ? v : null)),
        ]),
        const SizedBox(height: 16),
        Text(tx('Home address *', 'گھر کا پتہ *'), style: t.titleSmall!.copyWith(fontWeight: FontWeight.w700)),
        const SizedBox(height: 6),
        TextField(
          controller: _line, inputFormatters: [LengthLimitingTextInputFormatter(200)],
          decoration: InputDecoration(labelText: tx('House no., street, area *', 'گھر نمبر، گلی، محلہ *'), hintText: 'House 12, Street 4, Gulgasht Colony', prefixIcon: Icon(Icons.home_outlined)),
        ),
        const SizedBox(height: 8),
        Card(
          margin: EdgeInsets.zero,
          color: _point != null ? SkColors.okBg : null,
          child: ListTile(
            leading: _locating
                ? const SizedBox(width: 24, height: 24, child: CircularProgressIndicator(strokeWidth: 2.5))
                : Icon(_point != null ? Icons.check_circle : Icons.location_searching, color: _point != null ? SkColors.ok : SkColors.brand),
            title: Text(_locating
                ? tx('Finding your location…', 'آپ کی جگہ ڈھونڈ رہے ہیں…')
                : _point == null
                    ? tx('Location not found', 'جگہ نہیں ملی')
                    : _fromGps
                        ? tx('Location found from the phone', 'جگہ فون سے خود مل گئی')
                        : tx('Location chosen on the map', 'جگہ نقشے پر چنی گئی')),
            subtitle: Text(_point == null ? tx('Turn on location, or choose on the map', 'لوکیشن آن کریں، یا نقشے پر چنیں') : tx('Not right? Move the pin on the map', 'ٹھیک نہیں؟ نقشے پر پن ہلائیں')),
            trailing: TextButton(onPressed: _openMap, child: Text(tx('Map', 'نقشہ'))),
          ),
        ),
        if (_point == null && !_locating)
          Align(
            alignment: Alignment.centerLeft,
            child: TextButton.icon(onPressed: _locate, icon: const Icon(Icons.my_location), label: Text(tx('Find my location again', 'میری جگہ دوبارہ ڈھونڈیں'))),
          ),
        const SizedBox(height: 12),
        TextField(
          controller: _landmark, inputFormatters: [LengthLimitingTextInputFormatter(120)],
          decoration: InputDecoration(labelText: tx('Nearby landmark (e.g. next to the mosque)', 'قریبی نشانی (جیسے: مسجد کے ساتھ)'), prefixIcon: Icon(Icons.place_outlined)),
        ),
        const SizedBox(height: 8),
        Text(tx("Mobile: ${me.valueOrNull?.phone ?? ref.watch(sessionProvider)?.phone ?? ''}", "موبائل: ${me.valueOrNull?.phone ?? ref.watch(sessionProvider)?.phone ?? ''}"), style: t.bodySmall),
        const SizedBox(height: 8),
        Card(
          margin: EdgeInsets.zero,
          child: ExpansionTile(
            key: ValueKey(_more),
            initiallyExpanded: _more,
            onExpansionChanged: (v) => _more = v,
            leading: const Icon(Icons.badge_outlined),
            title: Text((me.valueOrNull?.cnicRequired ?? false) ? tx('More details (CNIC required)', 'مزید معلومات (شناختی کارڈ ضروری)') : tx('More details (optional)', 'مزید معلومات (ضروری نہیں)')),
            subtitle: Text(tx("Father's name, CNIC, other/WhatsApp number, refund account", 'والد کا نام، شناختی کارڈ، دوسرا/واٹس ایپ نمبر، ریفنڈ کا اکاؤنٹ')),
            childrenPadding: const EdgeInsets.fromLTRB(12, 0, 12, 12),
            children: [
              TextField(controller: _father, inputFormatters: [LengthLimitingTextInputFormatter(80)], textCapitalization: TextCapitalization.words, decoration: InputDecoration(labelText: tx("Father's name", 'والد کا نام'))),
              const SizedBox(height: 10),
              TextField(
                controller: _cnic, inputFormatters: [LengthLimitingTextInputFormatter(15)],
                keyboardType: TextInputType.number,
                decoration: InputDecoration(
                    labelText: tx('CNIC number', 'شناختی کارڈ (CNIC) نمبر'),
                    hintText: '36302-1234567-1',
                    helperText: (me.valueOrNull?.hasCnic ?? false) ? tx('Given before: ${me.valueOrNull!.cnicMasked} (write a new one to change it)', 'پہلے دیا ہوا: ${me.valueOrNull!.cnicMasked} (بدلنا ہو تو نیا لکھیں)') : tx('Kept safe, no shop can see it', 'محفوظ رکھا جاتا ہے، کسی دکان کو نظر نہیں آتا')),
              ),
              const SizedBox(height: 10),
              TextField(controller: _alt, inputFormatters: [LengthLimitingTextInputFormatter(15)], keyboardType: TextInputType.phone, decoration: InputDecoration(labelText: tx('Other mobile number', 'دوسرا موبائل نمبر'), hintText: '03xx xxxxxxx')),
              const SizedBox(height: 10),
              TextField(controller: _whatsapp, inputFormatters: [LengthLimitingTextInputFormatter(15)], keyboardType: TextInputType.phone, decoration: InputDecoration(labelText: tx('WhatsApp number', 'واٹس ایپ نمبر'), hintText: '03xx xxxxxxx')),
              const SizedBox(height: 14),
              Align(alignment: Alignment.centerLeft, child: Text(tx('Account for refunds', 'ریفنڈ کے لیے اکاؤنٹ'), style: t.titleSmall!.copyWith(fontWeight: FontWeight.w700))),
              if (me.valueOrNull?.bank != null)
                Padding(
                  padding: const EdgeInsets.only(top: 4),
                  child: Text(tx('Now: ${me.valueOrNull!.bank!.title} · ${me.valueOrNull!.bank!.masked}', 'ابھی: ${me.valueOrNull!.bank!.title} · ${me.valueOrNull!.bank!.masked}'), style: t.bodySmall),
                ),
              const SizedBox(height: 6),
              Wrap(spacing: 8, children: [
                for (final (v, l) in [('easypaisa', tx('Easypaisa', 'ایزی پیسہ')), ('jazzcash', tx('JazzCash', 'جاز کیش')), ('bank', tx('Bank', 'بینک')), ('raast', tx('Raast', 'راست'))])
                  ChoiceChip(label: Text(l), selected: _bankMethod == v, onSelected: (_) => setState(() => _bankMethod = v)),
              ]),
              if (_bankMethod == 'bank') ...[
                const SizedBox(height: 10),
                TextField(controller: _bankName, inputFormatters: [LengthLimitingTextInputFormatter(60)], decoration: InputDecoration(labelText: tx('Bank name', 'بینک کا نام'), hintText: 'HBL, Meezan, UBL …')),
              ],
              const SizedBox(height: 10),
              TextField(controller: _bankTitle, inputFormatters: [LengthLimitingTextInputFormatter(80)], textCapitalization: TextCapitalization.words, decoration: InputDecoration(labelText: tx('Account holder name', 'اکاؤنٹ کس نام پر ہے'))),
              const SizedBox(height: 10),
              TextField(
                controller: _bankNumber, inputFormatters: [LengthLimitingTextInputFormatter(34)],
                keyboardType: _bankMethod == 'bank' ? TextInputType.text : TextInputType.phone,
                autocorrect: false,
                enableSuggestions: false,
                decoration: InputDecoration(
                    labelText: _bankMethod == 'bank' ? tx('IBAN or account number', 'IBAN یا اکاؤنٹ نمبر') : _bankMethod == 'raast' ? tx('Raast mobile number or IBAN', 'راست موبائل نمبر یا IBAN') : tx('Account mobile number', 'اکاؤنٹ والا موبائل نمبر'),
                    helperText: tx('You can leave this empty', 'خالی چھوڑ سکتے ہیں')),
              ),
            ],
          ),
        ),
        if (_error != null)
          Padding(padding: const EdgeInsets.only(top: 8), child: Text(_error!, style: TextStyle(color: Theme.of(context).colorScheme.error))),
        const SizedBox(height: 16),
        FilledButton(
          onPressed: _busy ? null : _save,
          child: _busy
              ? const SizedBox(width: 22, height: 22, child: CircularProgressIndicator(strokeWidth: 2.5, color: Colors.white))
              : Text(_editing ? tx('Save', 'محفوظ کریں') : tx('Register', 'رجسٹر کریں')),
        ),
      ]),
    );
  }
}
