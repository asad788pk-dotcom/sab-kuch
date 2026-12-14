import 'package:flutter/material.dart';
import 'package:flutter_core/flutter_core.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:image_picker/image_picker.dart';

import '../../../app/providers.dart';
import 'package:latlong2/latlong.dart';

import '../../addresses/data/current_location.dart';
import '../../addresses/domain/picked_address.dart';
import '../data/rx_repository.dart';
import '../domain/models.dart';

/// Step 1 of ordering medicine, three ways:
///  - photo of the doctor's prescription (AI reads it),
///  - typing medicine names + how many,
///  - photo of the medicine box / strip the customer already has (AI reads the printed name).
/// Then confirm the address and send to nearby pharmacies.
class RxUploadScreen extends ConsumerStatefulWidget {
  const RxUploadScreen({super.key, this.initialKind = RxKind.prescription});
  final RxKind initialKind;
  @override
  ConsumerState<RxUploadScreen> createState() => _RxUploadScreenState();
}

class _RxUploadScreenState extends ConsumerState<RxUploadScreen> {
  static const maxPhotos = 5;
  final _photos = <RxPhoto>[];
  final _note = TextEditingController();
  late RxKind _kind = widget.initialKind;
  final _rows = <_MedRow>[_MedRow()];
  /// "Kitne din ki dawai" (prescription only). null = full course as written on the prescription.
  int? _supplyDays;
  bool _busy = false;
  String? _error;

  bool _locating = false;
  String? _gpsNote; // shown under the address card

  @override
  void initState() {
    super.initState();
    _autoLocate();
  }

  /// Every order: deliver where the phone is now. If that is far from home, the GPS spot is used
  /// (one tap brings home back); if it is home, the saved house/street text is kept.
  Future<void> _autoLocate() async {
    setState(() => _locating = true);
    final here = await currentLocation();
    if (!mounted) return;
    setState(() => _locating = false);
    if (here == null) return;
    final home = _home();
    if (home != null && metresBetween(home.point, here) <= 300) {
      ref.read(deliveryAddressProvider.notifier).state = home;
      setState(() => _gpsNote = 'Aap ghar par hain: delivery ghar ke pate par.');
    } else {
      ref.read(deliveryAddressProvider.notifier).state = PickedAddress(point: here, text: gpsAddressText);
      setState(() => _gpsNote = home == null
          ? 'Delivery aap ki mojooda jagah par. Ghar/gali ka pata likhne ke liye upar dabayein.'
          : 'Aap ghar se door hain: delivery abhi ki jagah par hogi.');
    }
  }

  PickedAddress? _home() {
    final a = ref.read(meProvider).valueOrNull?.defaultAddress;
    return a == null ? null : PickedAddress(point: LatLng(a.lat, a.lng), text: a.text);
  }

  static const units = ['patta (strip)', 'dabba (box)', 'bottle', 'tube', 'adad (piece)', 'injection'];

  Future<void> _pick(ImageSource src) async {
    final picker = ImagePicker();
    final files = src == ImageSource.camera
        ? [if (await picker.pickImage(source: src, imageQuality: 85, maxWidth: 2000) case final f?) f]
        : await picker.pickMultiImage(imageQuality: 85, maxWidth: 2000, limit: maxPhotos - _photos.length);
    for (final f in files.take(maxPhotos - _photos.length)) {
      final bytes = await f.readAsBytes();
      _photos.add(RxPhoto(f.name, bytes, f.mimeType ?? 'image/jpeg'));
    }
    if (mounted) setState(() {});
  }

  Future<void> _send() async {
    final items = [
      for (final r in _rows)
        if (r.name.text.trim().isNotEmpty) TypedMedicine(r.name.text.trim(), r.qty, r.unit.split(' ').first),
    ];
    if (_kind == RxKind.medicineList) {
      if (items.isEmpty) return setState(() => _error = 'Kam az kam aik dawai ka naam likhein.');
      if (items.any((i) => i.name.length < 2)) return setState(() => _error = 'Dawai ka naam poora likhein.');
    } else if (_photos.isEmpty) {
      return setState(() => _error = _kind == RxKind.prescription ? 'Kam az kam 1 photo lagayein.' : 'Dawai ke dabbe ya pattay ki photo lagayein.');
    }
    final address = ref.read(deliveryAddressProvider);
    if (address == null) return setState(() => _error = 'Naqshay par delivery ki jagah chunein.');
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final id = await ref.read(rxRepositoryProvider).upload(_photos,
          lat: address.point.latitude, lng: address.point.longitude, addressText: address.text, note: _note.text.trim(),
          kind: _kind, items: _kind == RxKind.medicineList ? items : const [],
          supplyDays: _kind == RxKind.prescription ? _supplyDays : null);
      if (mounted) context.pushReplacement('/rx/$id');
    } catch (e) {
      setState(() => _error = friendlyError(e));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context).textTheme;
    return Scaffold(
      appBar: AppBar(title: const Text('Dawai mangwayein')),
      body: ListView(padding: const EdgeInsets.fromLTRB(16, 0, 16, 24), children: [
        SegmentedButton<RxKind>(
          showSelectedIcon: false,
          segments: const [
            ButtonSegment(value: RxKind.prescription, icon: Icon(Icons.receipt_long_outlined), label: Text('Nuskha')),
            ButtonSegment(value: RxKind.medicineList, icon: Icon(Icons.edit_note), label: Text('Naam likhein')),
            ButtonSegment(value: RxKind.medicinePhoto, icon: Icon(Icons.medication_outlined), label: Text('Dabba/patta')),
          ],
          selected: {_kind},
          onSelectionChanged: _busy ? null : (s) => setState(() {
                _kind = s.first;
                _error = null;
              }),
        ),
        const SizedBox(height: 12),
        Text(switch (_kind) {
          RxKind.prescription => 'Doctor ke nuskhay ki saaf photo lein. Sab dawaiyan aur doctor ka naam nazar aayein.',
          RxKind.medicineList => 'Dawai ka naam aur kitni chahiye, likh dein. Pharmacist check kar ke qeemat bhejega.',
          RxKind.medicinePhoto => 'Jo dawai pehle li thi, us ke dabbe ya pattay ki photo lein jahan naam likha ho. AI naam parh lega.',
        }, style: t.bodyMedium),
        const SizedBox(height: 12),
        if (_kind == RxKind.medicineList) ...[
          for (var i = 0; i < _rows.length; i++) _medRow(i),
          Align(
            alignment: Alignment.centerLeft,
            child: TextButton.icon(
              onPressed: _rows.length >= 30 ? null : () => setState(() => _rows.add(_MedRow())),
              icon: const Icon(Icons.add),
              label: const Text('Aur dawai'),
            ),
          ),
        ] else ...[
        if (_photos.isEmpty)
          Container(
            height: 180,
            alignment: Alignment.center,
            decoration: BoxDecoration(
              color: Colors.white,
              borderRadius: BorderRadius.circular(16),
              border: Border.all(color: SkColors.line, width: 2),
            ),
            child: const Column(mainAxisSize: MainAxisSize.min, children: [
              Icon(Icons.receipt_long_outlined, size: 48, color: Colors.black38),
              SizedBox(height: 8),
              Text('Abhi koi photo nahi', style: TextStyle(color: Colors.black54)),
            ]),
          )
        else
          Wrap(spacing: 8, runSpacing: 8, children: [
            for (var i = 0; i < _photos.length; i++)
              Stack(children: [
                ClipRRect(
                  borderRadius: BorderRadius.circular(12),
                  child: Image.memory(_photos[i].bytes, width: 104, height: 130, fit: BoxFit.cover),
                ),
                Positioned(
                  right: 2,
                  top: 2,
                  child: IconButton.filled(
                    tooltip: 'Hatayein',
                    style: IconButton.styleFrom(backgroundColor: Colors.black54),
                    iconSize: 18,
                    onPressed: () => setState(() => _photos.removeAt(i)),
                    icon: const Icon(Icons.close),
                  ),
                ),
              ]),
          ]),
        const SizedBox(height: 12),
        Row(children: [
          Expanded(
            child: OutlinedButton.icon(
              onPressed: _photos.length >= maxPhotos || _busy ? null : () => _pick(ImageSource.camera),
              icon: const Icon(Icons.photo_camera_outlined),
              label: const Text('Camera'),
            ),
          ),
          const SizedBox(width: 10),
          Expanded(
            child: OutlinedButton.icon(
              onPressed: _photos.length >= maxPhotos || _busy ? null : () => _pick(ImageSource.gallery),
              icon: const Icon(Icons.photo_library_outlined),
              label: const Text('Gallery'),
            ),
          ),
        ]),
        Padding(
          padding: const EdgeInsets.only(top: 4),
          child: Text('${_photos.length}/$maxPhotos photos', style: t.bodySmall),
        ),
        if (_kind == RxKind.prescription) ...[
          const SizedBox(height: 14),
          _supplyPicker(t),
        ],
        ],
        const SizedBox(height: 16),
        Card(
          margin: EdgeInsets.zero,
          child: ListTile(
            leading: const Icon(Icons.location_on, color: SkColors.brand),
            title: Text(ref.watch(deliveryAddressProvider)?.text ?? 'Delivery ki jagah chunein'),
            subtitle: Text(_locating ? 'Aap ki jagah dhoond rahe hain…' : 'Naqshay par badlein'),
            trailing: const Icon(Icons.chevron_right),
            onTap: () async {
              final picked = await context.push<PickedAddress>('/address', extra: ref.read(deliveryAddressProvider));
              if (picked != null) ref.read(deliveryAddressProvider.notifier).state = picked;
            },
          ),
        ),
        if (_gpsNote != null)
          Padding(
            padding: const EdgeInsets.only(top: 6),
            child: Row(children: [
              const Icon(Icons.my_location, size: 16, color: SkColors.ok),
              const SizedBox(width: 6),
              Expanded(child: Text(_gpsNote!, style: const TextStyle(color: Colors.black54))),
              if (_home() != null && ref.watch(deliveryAddressProvider) != null && isGpsAddress(ref.watch(deliveryAddressProvider)!))
                TextButton(
                  onPressed: () => setState(() {
                    ref.read(deliveryAddressProvider.notifier).state = _home();
                    _gpsNote = 'Delivery ghar ke pate par.';
                  }),
                  child: const Text('Ghar par bhejein'),
                ),
            ]),
          ),
        const SizedBox(height: 12),
        TextField(
          controller: _note,
          maxLength: 300,
          decoration: InputDecoration(
              labelText: _kind == RxKind.medicinePhoto ? 'Kitni chahiye? (jaise: 2 pattay)' : 'Pharmacist ke liye note (optional)'),
        ),
        if (_error != null) Text(_error!, style: TextStyle(color: Theme.of(context).colorScheme.error)),
        const SizedBox(height: 8),
        FilledButton(
          onPressed: _busy ? null : _send,
          child: _busy
              ? const SizedBox(width: 22, height: 22, child: CircularProgressIndicator(strokeWidth: 2.5, color: Colors.white))
              : const Text('Bhejein'),
        ),
      ]),
    );
  }

  /// One tap: 1 / 3 / 7 days, 1 / 2 months, the full course, or any number of days.
  /// The pharmacy is told the choice and cannot bill more medicine than that.
  Widget _supplyPicker(TextTheme t) {
    final presetDays = {for (final p in SupplyChoice.presets) p.days};
    final custom = _supplyDays != null && !presetDays.contains(_supplyDays);
    return Card(
      margin: EdgeInsets.zero,
      child: Padding(
        padding: const EdgeInsets.fromLTRB(14, 12, 14, 14),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Row(children: [
            const Icon(Icons.calendar_month_outlined, color: SkColors.brand),
            const SizedBox(width: 8),
            Expanded(child: Text('Dawai kitne din ki chahiye?', style: t.titleMedium?.copyWith(fontWeight: FontWeight.w700))),
          ]),
          const SizedBox(height: 4),
          Text('Pharmacy sirf itni hi dawai bhejegi, is se zyada nahi.', style: t.bodySmall?.copyWith(color: Colors.black54)),
          const SizedBox(height: 10),
          Wrap(spacing: 8, runSpacing: 8, children: [
            for (final p in SupplyChoice.presets)
              ChoiceChip(
                label: Text(p.label),
                selected: !custom && _supplyDays == p.days,
                onSelected: _busy ? null : (_) => setState(() => _supplyDays = p.days),
              ),
            ChoiceChip(
              avatar: custom ? null : const Icon(Icons.edit_calendar_outlined, size: 18),
              label: Text(custom ? 'Apni marzi: $_supplyDays din' : 'Apni marzi'),
              selected: custom,
              onSelected: _busy ? null : (_) => _askDays(),
            ),
          ]),
          const SizedBox(height: 8),
          Text('Chuna: ${SupplyChoice.describe(_supplyDays)}', style: t.bodyMedium?.copyWith(fontWeight: FontWeight.w600, color: SkColors.ok)),
        ]),
      ),
    );
  }

  Future<void> _askDays() async {
    final c = TextEditingController(text: _supplyDays?.toString() ?? '');
    final days = await showDialog<int>(
      context: context,
      builder: (ctx) {
        void done() {
          final n = int.tryParse(c.text.trim());
          if (n != null && n >= 1 && n <= 365) Navigator.of(ctx).pop(n);
        }
        return AlertDialog(
          title: const Text('Kitne din ki dawai?'),
          content: TextField(
            controller: c,
            autofocus: true,
            keyboardType: TextInputType.number,
            maxLength: 3,
            decoration: const InputDecoration(labelText: 'Din (1 se 365)', hintText: 'jaise: 10'),
            onSubmitted: (_) => done(),
          ),
          actions: [
            TextButton(onPressed: () => Navigator.of(ctx).pop(), child: const Text('Wapas')),
            FilledButton(onPressed: done, child: const Text('Theek hai')),
          ],
        );
      },
    );
    if (days != null && mounted) setState(() => _supplyDays = days);
  }

  Widget _medRow(int i) {
    final r = _rows[i];
    return Card(
      margin: const EdgeInsets.only(bottom: 8),
      child: Padding(
        padding: const EdgeInsets.fromLTRB(12, 8, 4, 8),
        child: Column(children: [
          Row(children: [
            Expanded(
              child: TextField(
                controller: r.name,
                textCapitalization: TextCapitalization.words,
                decoration: InputDecoration(labelText: 'Dawai ${i + 1} ka naam', hintText: 'jaise: Panadol 500mg'),
              ),
            ),
            if (_rows.length > 1)
              IconButton(tooltip: 'Hatayein', onPressed: () => setState(() => _rows.removeAt(i)), icon: const Icon(Icons.delete_outline)),
          ]),
          const SizedBox(height: 6),
          Row(children: [
            IconButton.outlined(
              tooltip: 'Kam',
              onPressed: r.qty > 1 ? () => setState(() => r.qty--) : null,
              icon: const Icon(Icons.remove),
            ),
            SizedBox(width: 40, child: Text('${r.qty}', textAlign: TextAlign.center, style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w700))),
            IconButton.outlined(
              tooltip: 'Zyada',
              onPressed: r.qty < 500 ? () => setState(() => r.qty++) : null,
              icon: const Icon(Icons.add),
            ),
            const SizedBox(width: 10),
            Expanded(
              child: DropdownButton<String>(
                isExpanded: true,
                value: r.unit,
                items: [for (final u in units) DropdownMenuItem(value: u, child: Text(u))],
                onChanged: (v) => setState(() => r.unit = v ?? r.unit),
              ),
            ),
          ]),
        ]),
      ),
    );
  }
}

class _MedRow {
  final name = TextEditingController();
  int qty = 1;
  String unit = _RxUploadScreenState.units.first;
}
