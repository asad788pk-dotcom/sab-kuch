import 'package:flutter/material.dart';
import 'package:flutter_core/flutter_core.dart';
import 'package:go_router/go_router.dart';
import 'package:latlong2/latlong.dart';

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
  late final _text = TextEditingController(text: widget.initial?.text ?? '');
  String? _error;

  void _done() {
    if (_text.text.trim().length < 5) return setState(() => _error = 'Ghar/gali ka pata likhein (kam az kam 5 huroof).');
    context.pop(PickedAddress(point: _center, text: _text.text.trim()));
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Delivery ki jagah')),
      body: Column(children: [
        Expanded(
          child: Stack(alignment: Alignment.center, children: [
            SkMap(center: _center, zoom: 16, onMoved: (c) => setState(() => _center = c)),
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
                  child: Text('Naqsha khiskayein taa ke laal pin aap ke ghar par aa jaye.\n'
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
                TextField(
                  controller: _text,
                  decoration: InputDecoration(labelText: 'Ghar no., gali, mohalla', hintText: 'House 12, Street 4, Gulgasht Colony', errorText: _error),
                ),
                const SizedBox(height: 12),
                FilledButton(onPressed: _done, child: const Text('Yahan deliver karein')),
              ]),
            ),
          ),
        ),
      ]),
    );
  }
}
