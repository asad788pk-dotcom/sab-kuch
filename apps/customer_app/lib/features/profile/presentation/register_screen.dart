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
      if (here != null) {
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
    if (name.length < 3) return setState(() => _error = 'Apna poora naam likhein.');
    if (_line.text.trim().length < 5) return setState(() => _error = 'Ghar no., gali aur mohalla likhein.');
    if (_point == null) return setState(() => _error = 'Ghar ki jagah chahiye: "Meri jagah" dabayein ya naqshay par chunein.');
    final email = _email.text.trim();
    if (email.isNotEmpty && !RegExp(r'^[^@\s]+@[^@\s]+\.[^@\s]+$').hasMatch(email)) {
      return setState(() => _error = 'Email theek nahi. Khali chhor sakte hain.');
    }
    final cnic = _cnic.text.trim();
    final me0 = ref.read(meProvider).valueOrNull;
    if (cnic.isEmpty && (me0?.cnicRequired ?? false) && !(me0?.hasCnic ?? false)) {
      return setState(() {
        _more = true;
        _error = 'Shanakhti card (CNIC) number likhein.';
      });
    }
    if (cnic.isNotEmpty && cnic.replaceAll('-', '').length != 13) {
      return setState(() => _error = 'CNIC 13 hindsay ka hota hai (36302-1234567-1).');
    }
    final number = _bankNumber.text.trim();
    if (number.isNotEmpty && _bankTitle.text.trim().length < 3) {
      return setState(() => _error = 'Account kis naam par hai, woh likhein.');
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
        title: Text(_editing ? 'Mera profile' : 'Register karein'),
        automaticallyImplyLeading: _editing,
        actions: [
          if (!_editing)
            TextButton(onPressed: () => ref.read(sessionProvider.notifier).signOut(), child: const Text('Logout')),
        ],
      ),
      body: ListView(padding: const EdgeInsets.fromLTRB(16, 0, 16, 24), children: [
        if (!_editing) ...[
          Text('Khush aamdeed! Bas aik dafa yeh form bharein.', style: t.titleMedium!.copyWith(fontWeight: FontWeight.w700)),
          const SizedBox(height: 4),
          Text('Aap ka naam aur ghar ka pata rider aur pharmacy ko delivery ke liye chahiye.', style: t.bodyMedium!.copyWith(color: Colors.black54)),
          const SizedBox(height: 16),
        ],
        TextField(
          controller: _name, inputFormatters: [LengthLimitingTextInputFormatter(80)],
          textCapitalization: TextCapitalization.words,
          decoration: const InputDecoration(labelText: 'Poora naam *', prefixIcon: Icon(Icons.person_outline)),
        ),
        const SizedBox(height: 12),
        TextField(
          controller: _email, inputFormatters: [LengthLimitingTextInputFormatter(120)],
          keyboardType: TextInputType.emailAddress,
          decoration: const InputDecoration(labelText: 'Email (zaroori nahi)', prefixIcon: Icon(Icons.mail_outline)),
        ),
        const SizedBox(height: 12),
        Wrap(spacing: 8, crossAxisAlignment: WrapCrossAlignment.center, children: [
          const Text('Jins:'),
          for (final (v, l) in const [('male', 'Mard'), ('female', 'Khatoon'), ('other', 'Koi aur')])
            ChoiceChip(label: Text(l), selected: _gender == v, onSelected: (s) => setState(() => _gender = s ? v : null)),
        ]),
        const SizedBox(height: 16),
        Text('Ghar ka pata *', style: t.titleSmall!.copyWith(fontWeight: FontWeight.w700)),
        const SizedBox(height: 6),
        TextField(
          controller: _line, inputFormatters: [LengthLimitingTextInputFormatter(200)],
          decoration: const InputDecoration(labelText: 'Ghar no., gali, mohalla *', hintText: 'House 12, Street 4, Gulgasht Colony', prefixIcon: Icon(Icons.home_outlined)),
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
                ? 'Aap ki jagah dhoond rahe hain…'
                : _point == null
                    ? 'Jagah nahi mili'
                    : _fromGps
                        ? 'Jagah phone se khud mil gayi'
                        : 'Jagah naqshay par chuni gayi'),
            subtitle: Text(_point == null ? 'Location on karein, ya naqshay par chunein' : 'Theek nahi? Naqshay par pin hilayein'),
            trailing: TextButton(onPressed: _openMap, child: const Text('Naqsha')),
          ),
        ),
        if (_point == null && !_locating)
          Align(
            alignment: Alignment.centerLeft,
            child: TextButton.icon(onPressed: _locate, icon: const Icon(Icons.my_location), label: const Text('Meri jagah dobara dhoondein')),
          ),
        const SizedBox(height: 12),
        TextField(
          controller: _landmark, inputFormatters: [LengthLimitingTextInputFormatter(120)],
          decoration: const InputDecoration(labelText: 'Qareebi nishani (jaise: Masjid ke saath)', prefixIcon: Icon(Icons.place_outlined)),
        ),
        const SizedBox(height: 8),
        Text('Mobile: ${me.valueOrNull?.phone ?? ref.watch(sessionProvider)?.phone ?? ''}', style: t.bodySmall),
        const SizedBox(height: 8),
        Card(
          margin: EdgeInsets.zero,
          child: ExpansionTile(
            key: ValueKey(_more),
            initiallyExpanded: _more,
            onExpansionChanged: (v) => _more = v,
            leading: const Icon(Icons.badge_outlined),
            title: Text((me.valueOrNull?.cnicRequired ?? false) ? 'Mazeed maloomat (CNIC zaroori)' : 'Mazeed maloomat (zaroori nahi)'),
            subtitle: const Text('Walid ka naam, CNIC, doosra/WhatsApp number, refund ka account'),
            childrenPadding: const EdgeInsets.fromLTRB(12, 0, 12, 12),
            children: [
              TextField(controller: _father, inputFormatters: [LengthLimitingTextInputFormatter(80)], textCapitalization: TextCapitalization.words, decoration: const InputDecoration(labelText: 'Walid ka naam')),
              const SizedBox(height: 10),
              TextField(
                controller: _cnic, inputFormatters: [LengthLimitingTextInputFormatter(15)],
                keyboardType: TextInputType.number,
                decoration: InputDecoration(
                    labelText: 'Shanakhti card (CNIC) number',
                    hintText: '36302-1234567-1',
                    helperText: (me.valueOrNull?.hasCnic ?? false) ? 'Pehle diya hua: ${me.valueOrNull!.cnicMasked} (badalna ho to naya likhein)' : 'Mehfooz rakha jata hai, kisi dukaan ko nazar nahi aata'),
              ),
              const SizedBox(height: 10),
              TextField(controller: _alt, inputFormatters: [LengthLimitingTextInputFormatter(15)], keyboardType: TextInputType.phone, decoration: const InputDecoration(labelText: 'Doosra mobile number', hintText: '03xx xxxxxxx')),
              const SizedBox(height: 10),
              TextField(controller: _whatsapp, inputFormatters: [LengthLimitingTextInputFormatter(15)], keyboardType: TextInputType.phone, decoration: const InputDecoration(labelText: 'WhatsApp number', hintText: '03xx xxxxxxx')),
              const SizedBox(height: 14),
              Align(alignment: Alignment.centerLeft, child: Text('Refund ke liye account', style: t.titleSmall!.copyWith(fontWeight: FontWeight.w700))),
              if (me.valueOrNull?.bank != null)
                Padding(
                  padding: const EdgeInsets.only(top: 4),
                  child: Text('Abhi: ${me.valueOrNull!.bank!.title} · ${me.valueOrNull!.bank!.masked}', style: t.bodySmall),
                ),
              const SizedBox(height: 6),
              Wrap(spacing: 8, children: [
                for (final (v, l) in const [('easypaisa', 'Easypaisa'), ('jazzcash', 'JazzCash'), ('bank', 'Bank'), ('raast', 'Raast')])
                  ChoiceChip(label: Text(l), selected: _bankMethod == v, onSelected: (_) => setState(() => _bankMethod = v)),
              ]),
              if (_bankMethod == 'bank') ...[
                const SizedBox(height: 10),
                TextField(controller: _bankName, inputFormatters: [LengthLimitingTextInputFormatter(60)], decoration: const InputDecoration(labelText: 'Bank ka naam', hintText: 'HBL, Meezan, UBL …')),
              ],
              const SizedBox(height: 10),
              TextField(controller: _bankTitle, inputFormatters: [LengthLimitingTextInputFormatter(80)], textCapitalization: TextCapitalization.words, decoration: const InputDecoration(labelText: 'Account kis naam par hai')),
              const SizedBox(height: 10),
              TextField(
                controller: _bankNumber, inputFormatters: [LengthLimitingTextInputFormatter(34)],
                keyboardType: _bankMethod == 'bank' ? TextInputType.text : TextInputType.phone,
                autocorrect: false,
                enableSuggestions: false,
                decoration: InputDecoration(
                    labelText: _bankMethod == 'bank' ? 'IBAN ya account number' : _bankMethod == 'raast' ? 'Raast mobile number ya IBAN' : 'Account wala mobile number',
                    helperText: 'Khaali chhor sakte hain'),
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
              : Text(_editing ? 'Save karein' : 'Register karein'),
        ),
      ]),
    );
  }
}
