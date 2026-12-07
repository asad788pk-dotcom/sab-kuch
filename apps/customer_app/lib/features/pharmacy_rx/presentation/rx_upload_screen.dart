import 'package:flutter/material.dart';
import 'package:flutter_core/flutter_core.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:image_picker/image_picker.dart';

import '../../../app/providers.dart';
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
  bool _busy = false;
  String? _error;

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
          kind: _kind, items: _kind == RxKind.medicineList ? items : const []);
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
        ],
        const SizedBox(height: 16),
        Card(
          margin: EdgeInsets.zero,
          child: ListTile(
            leading: const Icon(Icons.location_on, color: SkColors.brand),
            title: Text(ref.watch(deliveryAddressProvider)?.text ?? 'Delivery ki jagah chunein'),
            subtitle: const Text('Naqshay par badlein'),
            trailing: const Icon(Icons.chevron_right),
            onTap: () async {
              final picked = await context.push<PickedAddress>('/address', extra: ref.read(deliveryAddressProvider));
              if (picked != null) ref.read(deliveryAddressProvider.notifier).state = picked;
            },
          ),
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
