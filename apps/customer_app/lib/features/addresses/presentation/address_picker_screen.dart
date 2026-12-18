import 'package:flutter/material.dart';
import 'package:flutter_core/flutter_core.dart';
import 'package:go_router/go_router.dart';
import 'package:latlong2/latlong.dart';

import 'package:flutter_map/flutter_map.dart' show MapController;

import '../data/current_location.dart';
import '../domain/picked_address.dart';

/// Move the map until the pin sits on the house, write the house/street, confirm.
/// Returns a [PickedAddress] with context.pop.
class AddressPickerScreen extends StatefulWidget {
  const AddressPickerScreen({super.key, this.initial});
  final PickedAddress? initial;
  @override
  State<AddressPickerScreen> createState() => _AddressPickerScreenState();
}

class _AddressPickerScreenState extends State<AddressPickerScreen> {
  late LatLng _center = widget.initial?.point ?? multanCentre;
  late final _text = TextEditingController(text: widget.initial == null || isGpsAddress(widget.initial!) ? '' : widget.initial!.text);
  final _map = MapController();
  bool _locating = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    // No spot yet: start where the phone is, so the customer only fine-tunes the pin.
    if (widget.initial == null) _goToMe();
  }

  Future<void> _goToMe() async {
    setState(() => _locating = true);
    final here = await currentLocation();
    if (!mounted) return;
    setState(() => _locating = false);
    if (here == null) {
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(tx('GPS not found. Turn on location, or move the map yourself.', 'GPS نہیں ملا۔ لوکیشن آن کریں، یا نقشہ خود کھسکائیں۔'))));
      return;
    }
    if (!inServiceArea(here)) {
      // Abroad or in another city: the delivery is in Multan, so stay on the Multan map.
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(tx('You are outside Multan. Pick an area below or move the map to the delivery address in Multan.', 'آپ ملتان سے باہر ہیں۔ نیچے سے علاقہ چنیں یا نقشہ کھسکا کر ملتان میں ڈیلیوری کا پتہ لگائیں۔'))));
      return;
    }
    _jump(here, 17);
  }

  void _jump(LatLng p, double zoom) {
    setState(() => _center = p);
    try {
      _map.move(p, zoom);
    } catch (_) {/* map not drawn yet: initialCenter is used */}
  }

  void _done() {
    if (_text.text.trim().length < 5) return setState(() => _error = tx('Write the house/street address (at least 5 letters).', 'گھر/گلی کا پتہ لکھیں (کم از کم 5 حروف)۔'));
    context.pop(PickedAddress(point: _center, text: _text.text.trim()));
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: Text(tx('Delivery location', 'ڈیلیوری کی جگہ'))),
      body: Column(children: [
        Expanded(
          child: Stack(alignment: Alignment.center, children: [
            SkMap(center: _center, zoom: 16, controller: _map, onMoved: (c) => setState(() => _center = c)),
            Positioned(
              right: 12,
              bottom: 12,
              child: FloatingActionButton.extended(
                heroTag: 'me',
                onPressed: _locating ? null : _goToMe,
                icon: _locating
                    ? const SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2))
                    : const Icon(Icons.my_location),
                label: Text(tx('My location', 'میری جگہ')),
              ),
            ),
            // Fixed centre pin: the map moves under it.
            const IgnorePointer(
              child: Padding(
                padding: EdgeInsets.only(bottom: 44),
                child: Icon(Icons.location_on, size: 52, color: SkColors.brand, shadows: [Shadow(blurRadius: 8, color: Colors.black38)]),
              ),
            ),
            Positioned(
              top: 12,
              left: 12,
              right: 12,
              child: Card(
                margin: EdgeInsets.zero,
                child: Padding(
                  padding: const EdgeInsets.all(12),
                  child: Text(tx('Move the map so the red pin sits on your home.\n', 'نقشہ کھسکائیں تاکہ لال پن آپ کے گھر پر آ جائے۔\n') +
                      '${_center.latitude.toStringAsFixed(5)}, ${_center.longitude.toStringAsFixed(5)}'),
                ),
              ),
            ),
          ]),
        ),
        Material(
          color: Colors.white,
          child: SafeArea(
            top: false,
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: Column(mainAxisSize: MainAxisSize.min, children: [
                // Areas: anyone (even abroad) can jump to the right part of Multan, then fine-tune the pin.
                SizedBox(
                  height: 40,
                  child: ListView(scrollDirection: Axis.horizontal, children: [
                    for (final (name, point) in multanAreas)
                      Padding(
                        padding: const EdgeInsets.only(right: 8),
                        child: ActionChip(label: Text(name), onPressed: () => _jump(point, 16)),
                      ),
                  ]),
                ),
                const SizedBox(height: 8),
                TextField(
                  controller: _text,
                  decoration: InputDecoration(labelText: tx('House no., street, area', 'گھر نمبر، گلی، محلہ'), hintText: 'House 12, Street 4, Gulgasht Colony', errorText: _error),
                ),
                const SizedBox(height: 12),
                FilledButton(onPressed: _done, child: Text(tx('Deliver here', 'یہاں ڈیلیور کریں'))),
              ]),
            ),
          ),
        ),
      ]),
    );
  }
}
