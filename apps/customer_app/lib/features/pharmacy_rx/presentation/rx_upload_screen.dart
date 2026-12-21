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
  final _photos = <_Shot>[];
  /// Photos the AI said can't be read, this visit. After two, the customer may keep one anyway.
  int _badCount = 0;
  bool _guideSeen = false;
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
    if (!inServiceArea(here)) {
      // Phone is in another city or abroad (ordering for family in Multan): never deliver to the
      // phone's spot. Keep the saved address, or ask for one, like every delivery app.
      setState(() => _gpsNote = home == null
          ? tx('You are outside Multan. Tap above and choose the delivery address in Multan.', 'آپ ملتان سے باہر ہیں۔ اوپر دبا کر ملتان میں ڈیلیوری کا پتہ چنیں۔')
          : tx('You are outside Multan: delivery to your saved address. Tap above to change it.', 'آپ ملتان سے باہر ہیں: ڈیلیوری آپ کے محفوظ پتے پر۔ بدلنے کے لیے اوپر دبائیں۔'));
      if (home != null) ref.read(deliveryAddressProvider.notifier).state = home;
      return;
    }
    if (home != null && metresBetween(home.point, here) <= 300) {
      ref.read(deliveryAddressProvider.notifier).state = home;
      setState(() => _gpsNote = tx('You are at home: delivery to your home address.', 'آپ گھر پر ہیں: ڈیلیوری گھر کے پتے پر۔'));
    } else {
      ref.read(deliveryAddressProvider.notifier).state = PickedAddress(point: here, text: gpsAddressText);
      setState(() => _gpsNote = home == null
          ? tx('Delivery to your current location. Tap above to write the house/street address.', 'ڈیلیوری آپ کی موجودہ جگہ پر۔ گھر/گلی کا پتہ لکھنے کے لیے اوپر دبائیں۔')
          : tx('You are away from home: delivery will be to where you are now.', 'آپ گھر سے دور ہیں: ڈیلیوری ابھی کی جگہ پر ہوگی۔'));
    }
  }

  PickedAddress? _home() {
    final a = ref.read(meProvider).valueOrNull?.defaultAddress;
    return a == null ? null : PickedAddress(point: LatLng(a.lat, a.lng), text: a.text);
  }

  /// Units: the first word is what the pharmacy receives; the label follows the chosen language.
  static const units = ['strip', 'box', 'bottle', 'tube', 'piece', 'injection'];
  static String unitLabel(String u) => switch (u) {
        'strip' => tx('Strip', 'پتہ'),
        'box' => tx('Box', 'ڈبہ'),
        'bottle' => tx('Bottle', 'بوتل'),
        'tube' => tx('Tube', 'ٹیوب'),
        'piece' => tx('Piece', 'عدد'),
        'injection' => tx('Injection', 'انجکشن'),
        _ => u,
      };

  Future<void> _pick(ImageSource src) async {
    // Before the first camera photo: show how to take it (light from above, page flat, phone straight above).
    if (src == ImageSource.camera && !_guideSeen && _photos.isEmpty) {
      final go = await _showGuide(withCamera: true);
      if (go != true || !mounted) return;
    }
    final picker = ImagePicker();
    final files = src == ImageSource.camera
        ? [if (await picker.pickImage(source: src, imageQuality: 85, maxWidth: 2000) case final f?) f]
        : await picker.pickMultiImage(imageQuality: 85, maxWidth: 2000, limit: maxPhotos - _photos.length);
    final added = <_Shot>[];
    for (final f in files.take(maxPhotos - _photos.length)) {
      final bytes = await f.readAsBytes();
      added.add(_Shot(RxPhoto(f.name, bytes, f.mimeType ?? 'image/jpeg')));
    }
    if (!mounted) return;
    setState(() {
      _photos.addAll(added);
      _error = null;
    });
    for (final s in added) {
      _check(s);
    }
  }

  /// The AI reads the photo now. A blurred, dark or cut-off photo is shown in red with how to take it again.
  Future<void> _check(_Shot s) async {
    final kind = _kind;
    setState(() {
      s.checking = true;
      s.kind = kind;
    });
    try {
      final c = await ref.read(rxRepositoryProvider).checkPhoto(s.photo, kind);
      if (!mounted || !_photos.contains(s)) return;
      setState(() {
        s.checkId = c.checkId;
        s.ok = c.ok;
        s.message = c.message;
        if (!c.ok) _badCount++;
      });
    } catch (_) {
      // No answer (network): the photo is sent as it is and the pharmacy reads it.
      if (!mounted || !_photos.contains(s)) return;
      setState(() {
        s.checkId = null;
        s.ok = true;
      });
    } finally {
      if (mounted) setState(() => s.checking = false);
    }
  }

  /// Take this one again: remove it and open the camera.
  Future<void> _retake(_Shot s) async {
    setState(() => _photos.remove(s));
    await _pick(ImageSource.camera);
  }

  Future<bool?> _showGuide({bool withCamera = false}) {
    _guideSeen = true;
    final t = Theme.of(context).textTheme;
    return showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text(tx('How to take a clear photo', 'صاف تصویر کیسے لیں')),
        content: SingleChildScrollView(
          child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
            ClipRRect(
              borderRadius: BorderRadius.circular(12),
              child: Image.asset('assets/images/rx_photo_guide.png', fit: BoxFit.contain),
            ),
            const SizedBox(height: 12),
            for (final (icon, line) in _guideLines) _guideLine(icon, line, t),
          ]),
        ),
        actions: [
          if (withCamera) TextButton(onPressed: () => Navigator.of(ctx).pop(false), child: Text(tx('Back', 'واپس'))),
          FilledButton(
            onPressed: () => Navigator.of(ctx).pop(true),
            child: Text(withCamera ? tx('OK, open camera', 'ٹھیک ہے، کیمرہ کھولیں') : tx('OK', 'ٹھیک ہے')),
          ),
        ],
      ),
    );
  }

  static List<(IconData, String)> get _guideLines => [
        (Icons.wb_sunny_outlined, tx('Light from above, in daylight or under a bulb.', 'روشنی اوپر سے ہو، دن کی روشنی یا بلب کے نیچے۔')),
        (Icons.description_outlined, tx('Lay the prescription flat on a table, straight in front of you.', 'نسخہ میز پر سیدھا اور ہموار رکھیں۔')),
        (Icons.smartphone, tx('Hold the phone straight above it, not tilted. Keep your shadow off the paper.', 'فون کاغذ کے بالکل اوپر سیدھا رکھیں، ترچھا نہیں۔ اپنا سایہ کاغذ پر نہ پڑے۔')),
        (Icons.crop_free, tx('The whole page must be inside the photo. Hold still, then take it.', 'پورا کاغذ تصویر کے اندر ہو۔ فون ہلائے بغیر تصویر لیں۔')),
      ];

  Widget _guideLine(IconData icon, String line, TextTheme t) => Padding(
        padding: const EdgeInsets.only(bottom: 6),
        child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Icon(icon, size: 20, color: SkColors.brand),
          const SizedBox(width: 8),
          Expanded(child: Text(line, style: t.bodyMedium)),
        ]),
      );

  Future<void> _send() async {
    final items = [
      for (final r in _rows)
        if (r.name.text.trim().isNotEmpty) TypedMedicine(r.name.text.trim(), r.qty, r.unit.split(' ').first),
    ];
    if (_kind == RxKind.medicineList) {
      if (items.isEmpty) return setState(() => _error = tx('Write at least one medicine name.', 'کم از کم ایک دوائی کا نام لکھیں۔'));
      if (items.any((i) => i.name.length < 2)) return setState(() => _error = tx('Write the full medicine name.', 'دوائی کا نام پورا لکھیں۔'));
    } else if (_photos.isEmpty) {
      return setState(() => _error = _kind == RxKind.prescription ? tx('Add at least 1 photo.', 'کم از کم 1 تصویر لگائیں۔') : tx('Add a photo of the medicine box or strip.', 'دوائی کے ڈبے یا پتے کی تصویر لگائیں۔'));
    } else if (_photos.any((s) => s.checking)) {
      return setState(() => _error = tx('Please wait, the photo is being checked.', 'ذرا رکیں، تصویر چیک ہو رہی ہے۔'));
    } else if (_photos.any((s) => s.ok == false && !s.keepAnyway)) {
      return setState(() => _error = tx('A photo can\'t be read. Take it again (see the red photo).', 'ایک تصویر پڑھی نہیں جا رہی۔ لال نشان والی تصویر دوبارہ لیں۔'));
    }
    final address = ref.read(deliveryAddressProvider);
    if (address == null) return setState(() => _error = tx('Choose the delivery location on the map.', 'نقشے پر ڈیلیوری کی جگہ چنیں۔'));
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final photos = _photos;
      // Checked photos go by id (the pharmacy gets their reading at once); the rest go as photos.
      final byId = [for (final s in photos) if (s.checkId != null && s.kind == _kind) s.checkId!];
      final asFiles = [for (final s in photos) if (s.checkId == null || s.kind != _kind) s.photo];
      final id = await ref.read(rxRepositoryProvider).upload(asFiles,
          checkIds: byId,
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
      appBar: AppBar(title: Text(tx('Order medicine', 'دوائی منگوائیں'))),
      body: ListView(padding: const EdgeInsets.fromLTRB(16, 0, 16, 24), children: [
        SegmentedButton<RxKind>(
          showSelectedIcon: false,
          segments: [
            ButtonSegment(value: RxKind.prescription, icon: Icon(Icons.receipt_long_outlined), label: FittedBox(fit: BoxFit.scaleDown, child: Text(tx('Prescription', 'نسخہ'), maxLines: 1))),
            ButtonSegment(value: RxKind.medicineList, icon: Icon(Icons.edit_note), label: FittedBox(fit: BoxFit.scaleDown, child: Text(tx('Type names', 'نام لکھیں'), maxLines: 1))),
            ButtonSegment(value: RxKind.medicinePhoto, icon: Icon(Icons.medication_outlined), label: FittedBox(fit: BoxFit.scaleDown, child: Text(tx('Box/strip', 'ڈبہ/پتہ'), maxLines: 1))),
          ],
          selected: {_kind},
          onSelectionChanged: _busy
              ? null
              : (sel) {
                  setState(() {
                    _kind = sel.first;
                    _error = null;
                  });
                  // A photo checked as a prescription is read again as a box/strip (and the other way).
                  if (_kind != RxKind.medicineList) {
                    for (final s in _photos) {
                      if (!s.checking && s.kind != _kind) _check(s);
                    }
                  }
                },
        ),
        const SizedBox(height: 12),
        Text(switch (_kind) {
          RxKind.prescription => tx("Take a clear photo of the doctor's prescription. All medicines and the doctor's name should be visible.", 'ڈاکٹر کے نسخے کی صاف تصویر لیں۔ سب دوائیاں اور ڈاکٹر کا نام نظر آئیں۔'),
          RxKind.medicineList => tx('Write the medicine name and how much you need. A pharmacist will check and send a price.', 'دوائی کا نام اور کتنی چاہیے، لکھ دیں۔ فارماسسٹ چیک کر کے قیمت بھیجے گا۔'),
          RxKind.medicinePhoto => tx('Take a photo of the box or strip of the medicine you had before, where the name is written. The AI will read the name.', 'جو دوائی پہلے لی تھی، اس کے ڈبے یا پتے کی تصویر لیں جہاں نام لکھا ہو۔ AI نام پڑھ لے گا۔'),
        }, style: t.bodyMedium),
        const SizedBox(height: 12),
        if (_kind == RxKind.medicineList) ...[
          for (var i = 0; i < _rows.length; i++) _medRow(i),
          Align(
            alignment: Alignment.centerLeft,
            child: TextButton.icon(
              onPressed: _rows.length >= 30 ? null : () => setState(() => _rows.add(_MedRow())),
              icon: const Icon(Icons.add),
              label: Text(tx('More medicine', 'اور دوائی')),
            ),
          ),
        ] else ...[
        if (_photos.isEmpty && _kind != RxKind.prescription)
          Container(
            height: 180,
            alignment: Alignment.center,
            decoration: BoxDecoration(
              color: Colors.white,
              borderRadius: BorderRadius.circular(16),
              border: Border.all(color: SkColors.line, width: 2),
            ),
            child: Column(mainAxisSize: MainAxisSize.min, children: [
              Icon(Icons.receipt_long_outlined, size: 48, color: Colors.black38),
              SizedBox(height: 8),
              Text(tx('No photo yet', 'ابھی کوئی تصویر نہیں'), style: TextStyle(color: Colors.black54)),
            ]),
          ),
        if (_kind == RxKind.prescription && _photos.isEmpty) ...[
          const SizedBox(height: 10),
          InkWell(
            borderRadius: BorderRadius.circular(16),
            onTap: _showGuide,
            child: Container(
              padding: const EdgeInsets.all(10),
              decoration: BoxDecoration(
                color: const Color(0xFFFFF8EC),
                borderRadius: BorderRadius.circular(16),
                border: Border.all(color: const Color(0xFFF2D9A8)),
              ),
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text(tx('How to take the photo', 'تصویر ایسے لیں'), style: t.titleSmall?.copyWith(fontWeight: FontWeight.w700)),
                const SizedBox(height: 8),
                ClipRRect(
                  borderRadius: BorderRadius.circular(12),
                  child: Image.asset('assets/images/rx_photo_guide.png', height: 150, width: double.infinity, fit: BoxFit.contain),
                ),
                const SizedBox(height: 8),
                for (final (icon, line) in _guideLines) _guideLine(icon, line, t),
              ]),
            ),
          ),
        ]
        else
        if (_photos.isNotEmpty) ...[
          Wrap(spacing: 8, runSpacing: 8, children: [
            for (final s in _photos) _thumb(s),
          ]),
          for (final s in _photos)
            if (s.ok == false && !s.keepAnyway) _badPhotoCard(s, t),
          if (_kind == RxKind.prescription)
            Align(
              alignment: AlignmentDirectional.centerStart,
              child: TextButton.icon(
                onPressed: _showGuide,
                icon: const Icon(Icons.lightbulb_outline, size: 18),
                label: Text(tx('How to take a clear photo', 'صاف تصویر کیسے لیں')),
              ),
            ),
        ],
        const SizedBox(height: 12),
        Row(children: [
          Expanded(
            child: OutlinedButton.icon(
              onPressed: _photos.length >= maxPhotos || _busy ? null : () => _pick(ImageSource.camera),
              icon: const Icon(Icons.photo_camera_outlined),
              label: Text(tx('Camera', 'کیمرہ')),
            ),
          ),
          const SizedBox(width: 10),
          Expanded(
            child: OutlinedButton.icon(
              onPressed: _photos.length >= maxPhotos || _busy ? null : () => _pick(ImageSource.gallery),
              icon: const Icon(Icons.photo_library_outlined),
              label: Text(tx('Gallery', 'گیلری')),
            ),
          ),
        ]),
        Padding(
          padding: const EdgeInsets.only(top: 4),
          child: Text('${_photos.length}/$maxPhotos ${tx('photos', 'تصویریں')}', style: t.bodySmall),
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
            title: Text(ref.watch(deliveryAddressProvider)?.text ?? tx('Choose delivery location', 'ڈیلیوری کی جگہ چنیں')),
            subtitle: Text(_locating ? tx('Finding your location…', 'آپ کی جگہ ڈھونڈ رہے ہیں…') : tx('Change on map', 'نقشے پر بدلیں')),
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
                    _gpsNote = tx('Delivery to your home address.', 'ڈیلیوری گھر کے پتے پر۔');
                  }),
                  child: Text(tx('Send to home', 'گھر پر بھیجیں')),
                ),
            ]),
          ),
        const SizedBox(height: 12),
        TextField(
          controller: _note,
          maxLength: 300,
          decoration: InputDecoration(
              labelText: _kind == RxKind.medicinePhoto ? tx('How much? (e.g. 2 strips)', 'کتنی چاہیے؟ (جیسے: 2 پتے)') : tx('Note for the pharmacist (optional)', 'فارماسسٹ کے لیے نوٹ (اختیاری)')),
        ),
        if (_error != null) Text(_error!, style: TextStyle(color: Theme.of(context).colorScheme.error)),
        const SizedBox(height: 8),
        FilledButton(
          onPressed: _busy || _photos.any((s) => s.checking) && _kind != RxKind.medicineList ? null : _send,
          child: _busy
              ? const SizedBox(width: 22, height: 22, child: CircularProgressIndicator(strokeWidth: 2.5, color: Colors.white))
              : Text(tx('Send', 'بھیجیں')),
        ),
      ]),
    );
  }

  Widget _thumb(_Shot s) {
    final bad = s.ok == false && !s.keepAnyway;
    return Stack(children: [
      Container(
        decoration: BoxDecoration(
          borderRadius: BorderRadius.circular(14),
          border: Border.all(width: 3, color: bad ? Colors.red : s.ok == true ? SkColors.ok : Colors.transparent),
        ),
        child: ClipRRect(
          borderRadius: BorderRadius.circular(11),
          child: Image.memory(s.photo.bytes, width: 104, height: 130, fit: BoxFit.cover),
        ),
      ),
      if (s.checking)
        Positioned.fill(
          child: Container(
            decoration: BoxDecoration(color: Colors.black45, borderRadius: BorderRadius.circular(14)),
            child: Column(mainAxisAlignment: MainAxisAlignment.center, children: [
              const SizedBox(width: 26, height: 26, child: CircularProgressIndicator(strokeWidth: 3, color: Colors.white)),
              const SizedBox(height: 6),
              Text(tx('Checking…', 'چیک ہو رہی ہے…'), style: const TextStyle(color: Colors.white, fontSize: 12)),
            ]),
          ),
        ),
      if (!s.checking && s.ok != null)
        PositionedDirectional(
          start: 6,
          bottom: 6,
          child: CircleAvatar(
            radius: 13,
            backgroundColor: bad ? Colors.red : SkColors.ok,
            child: Icon(bad ? Icons.close : Icons.check, size: 18, color: Colors.white),
          ),
        ),
      Positioned(
        right: 2,
        top: 2,
        child: IconButton.filled(
          tooltip: tx('Remove', 'ہٹائیں'),
          style: IconButton.styleFrom(backgroundColor: Colors.black54),
          iconSize: 18,
          onPressed: _busy ? null : () => setState(() => _photos.remove(s)),
          icon: const Icon(Icons.close),
        ),
      ),
    ]);
  }

  /// A photo the AI can't read: why, in simple words, and one tap to take it again.
  Widget _badPhotoCard(_Shot s, TextTheme t) => Card(
        margin: const EdgeInsets.only(top: 10),
        color: const Color(0xFFFFEBEE),
        child: Padding(
          padding: const EdgeInsets.fromLTRB(12, 10, 12, 8),
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
              ClipRRect(
                borderRadius: BorderRadius.circular(8),
                child: Image.memory(s.photo.bytes, width: 44, height: 56, fit: BoxFit.cover),
              ),
              const SizedBox(width: 10),
              Expanded(
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text(tx('This photo can\'t be read', 'یہ تصویر پڑھی نہیں جا رہی'),
                      style: t.titleSmall?.copyWith(color: Colors.red.shade800, fontWeight: FontWeight.w700)),
                  const SizedBox(height: 2),
                  Text(s.message ?? tx('Take it again in good light, straight from above.', 'اچھی روشنی میں اوپر سے سیدھی دوبارہ تصویر لیں۔'), style: t.bodyMedium),
                ]),
              ),
            ]),
            const SizedBox(height: 6),
            Wrap(spacing: 8, crossAxisAlignment: WrapCrossAlignment.center, children: [
              FilledButton.icon(
                onPressed: _busy ? null : () => _retake(s),
                icon: const Icon(Icons.photo_camera_outlined),
                label: Text(tx('Take again', 'دوبارہ تصویر لیں')),
              ),
              // After two unreadable photos the customer is not stuck: the pharmacist can still try.
              if (_badCount >= 2)
                TextButton(
                  onPressed: _busy ? null : () => setState(() => s.keepAnyway = true),
                  child: Text(tx('Send this one anyway', 'پھر بھی یہی بھیجیں')),
                ),
            ]),
          ]),
        ),
      );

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
            Expanded(child: Text(tx('Medicine for how many days?', 'دوائی کتنے دن کی چاہیے؟'), style: t.titleMedium?.copyWith(fontWeight: FontWeight.w700))),
          ]),
          const SizedBox(height: 4),
          Text(tx('The pharmacy will send only this much medicine, not more.', 'فارمیسی صرف اتنی ہی دوائی بھیجے گی، اس سے زیادہ نہیں۔'), style: t.bodySmall?.copyWith(color: Colors.black54)),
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
              label: Text(custom ? tx('Custom: $_supplyDays days', 'اپنی مرضی: $_supplyDays دن') : tx('Custom', 'اپنی مرضی')),
              selected: custom,
              onSelected: _busy ? null : (_) => _askDays(),
            ),
          ]),
          const SizedBox(height: 8),
          Text(tx('Chosen: ${SupplyChoice.describe(_supplyDays)}', 'چنا: ${SupplyChoice.describe(_supplyDays)}'), style: t.bodyMedium?.copyWith(fontWeight: FontWeight.w600, color: SkColors.ok)),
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
          title: Text(tx('Medicine for how many days?', 'کتنے دن کی دوائی؟')),
          content: TextField(
            controller: c,
            autofocus: true,
            keyboardType: TextInputType.number,
            maxLength: 3,
            decoration: InputDecoration(labelText: tx('Days (1 to 365)', 'دن (1 سے 365)'), hintText: tx('e.g. 10', 'جیسے: 10')),
            onSubmitted: (_) => done(),
          ),
          actions: [
            TextButton(onPressed: () => Navigator.of(ctx).pop(), child: Text(tx('Back', 'واپس'))),
            FilledButton(onPressed: done, child: Text(tx('OK', 'ٹھیک ہے'))),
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
                decoration: InputDecoration(labelText: tx('Medicine ${i + 1} name', 'دوائی ${i + 1} کا نام'), hintText: tx('e.g. Panadol 500mg', 'جیسے: Panadol 500mg')),
              ),
            ),
            if (_rows.length > 1)
              IconButton(tooltip: tx('Remove', 'ہٹائیں'), onPressed: () => setState(() => _rows.removeAt(i)), icon: const Icon(Icons.delete_outline)),
          ]),
          const SizedBox(height: 6),
          Row(children: [
            IconButton.outlined(
              tooltip: tx('Less', 'کم'),
              onPressed: r.qty > 1 ? () => setState(() => r.qty--) : null,
              icon: const Icon(Icons.remove),
            ),
            SizedBox(width: 40, child: Text('${r.qty}', textAlign: TextAlign.center, style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w700))),
            IconButton.outlined(
              tooltip: tx('More', 'زیادہ'),
              onPressed: r.qty < 500 ? () => setState(() => r.qty++) : null,
              icon: const Icon(Icons.add),
            ),
            const SizedBox(width: 10),
            Expanded(
              child: DropdownButton<String>(
                isExpanded: true,
                value: r.unit,
                items: [for (final u in units) DropdownMenuItem(value: u, child: Text(unitLabel(u)))],
                onChanged: (v) => setState(() => r.unit = v ?? r.unit),
              ),
            ),
          ]),
        ]),
      ),
    );
  }
}

/// One photo on the send screen and what the AI said about it.
class _Shot {
  _Shot(this.photo);
  final RxPhoto photo;
  /// The kind it was checked as (a prescription and a box/strip are read differently).
  RxKind? kind;
  String? checkId;
  bool checking = false;
  /// null = not checked yet, false = can't be read, true = fine (or checked without AI).
  bool? ok;
  String? message;
  bool keepAnyway = false;
}

class _MedRow {
  final name = TextEditingController();
  int qty = 1;
  String unit = _RxUploadScreenState.units.first;
}
