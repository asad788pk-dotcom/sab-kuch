import 'package:flutter/material.dart';
import 'package:flutter_core/flutter_core.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:image_picker/image_picker.dart';

import '../../../app/providers.dart';
import '../../addresses/domain/picked_address.dart';
import '../data/rx_repository.dart';

/// Step 1 of the prescription journey: pick 1-5 photos, confirm address, send.
class RxUploadScreen extends ConsumerStatefulWidget {
  const RxUploadScreen({super.key});
  @override
  ConsumerState<RxUploadScreen> createState() => _RxUploadScreenState();
}

class _RxUploadScreenState extends ConsumerState<RxUploadScreen> {
  static const maxPhotos = 5;
  final _photos = <RxPhoto>[];
  final _note = TextEditingController();
  bool _busy = false;
  String? _error;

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
    if (_photos.isEmpty) return setState(() => _error = 'Kam az kam 1 photo lagayein.');
    final address = ref.read(deliveryAddressProvider);
    if (address == null) return setState(() => _error = 'Naqshay par delivery ki jagah chunein.');
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final id = await ref.read(rxRepositoryProvider).upload(_photos,
          lat: address.point.latitude, lng: address.point.longitude, addressText: address.text, note: _note.text.trim());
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
      appBar: AppBar(title: const Text('Prescription')),
      body: ListView(padding: const EdgeInsets.fromLTRB(16, 0, 16, 24), children: [
        Text('Nuskhay ki saaf photo lein. Sab dawaiyan aur doctor ka naam nazar aayein.', style: t.bodyMedium),
        const SizedBox(height: 12),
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
          decoration: const InputDecoration(labelText: 'Pharmacist ke liye note (optional)'),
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
}
