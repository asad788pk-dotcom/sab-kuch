import 'package:flutter/material.dart';
import 'package:flutter_core/flutter_core.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:latlong2/latlong.dart';

import '../../../app/providers.dart';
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
  String? _gender;
  PickedAddress? _home;
  bool _busy = false, _filled = false, _editing = false;
  String? _error;

  void _fillFrom(Me? me) {
    if (_filled || me == null) return;
    _filled = true;
    _editing = me.isRegistered;
    _name.text = me.fullName ?? '';
    _email.text = me.email ?? '';
    _gender = me.gender;
    final a = me.defaultAddress;
    if (a != null) {
      _home = PickedAddress(point: LatLng(a.lat, a.lng), text: a.line);
      _landmark.text = a.landmark ?? '';
    }
  }

  Future<void> _save() async {
    final name = _name.text.trim();
    if (name.length < 3) return setState(() => _error = 'Apna poora naam likhein.');
    if (_home == null) return setState(() => _error = 'Naqshay par apne ghar ki jagah chunein.');
    final email = _email.text.trim();
    if (email.isNotEmpty && !RegExp(r'^[^@\s]+@[^@\s]+\.[^@\s]+$').hasMatch(email)) {
      return setState(() => _error = 'Email theek nahi. Khali chhor sakte hain.');
    }
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final me = await ref.read(profileRepositoryProvider).save(
            fullName: name,
            email: email,
            gender: _gender,
            address: (line: _home!.text, landmark: _landmark.text.trim(), lat: _home!.point.latitude, lng: _home!.point.longitude),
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
          controller: _name,
          textCapitalization: TextCapitalization.words,
          decoration: const InputDecoration(labelText: 'Poora naam *', prefixIcon: Icon(Icons.person_outline)),
        ),
        const SizedBox(height: 12),
        TextField(
          controller: _email,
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
        Card(
          margin: EdgeInsets.zero,
          child: ListTile(
            leading: const Icon(Icons.home_outlined, color: SkColors.brand),
            title: Text(_home?.text ?? 'Naqshay par ghar ki jagah chunein'),
            subtitle: Text(_home == null ? 'Pin ghar par rakhein, gali/makan number likhein' : 'Badalne ke liye dabayein'),
            trailing: const Icon(Icons.chevron_right),
            onTap: () async {
              final picked = await context.push<PickedAddress>('/address', extra: _home);
              if (picked != null) setState(() => _home = picked);
            },
          ),
        ),
        const SizedBox(height: 12),
        TextField(
          controller: _landmark,
          decoration: const InputDecoration(labelText: 'Qareebi nishani (jaise: Masjid ke saath)', prefixIcon: Icon(Icons.place_outlined)),
        ),
        const SizedBox(height: 8),
        Text('Mobile: ${me.valueOrNull?.phone ?? ref.watch(sessionProvider)?.phone ?? ''}', style: t.bodySmall),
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
