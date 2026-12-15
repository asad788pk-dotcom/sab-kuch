import 'package:geolocator/geolocator.dart';
import 'package:latlong2/latlong.dart';

import '../../../app/config.dart';
import '../domain/picked_address.dart';

/// The phone's location right now (GPS / network), or null if the customer said no,
/// location is off, or it takes longer than 12 s. Never throws: the map pin is always the fallback.
Future<LatLng?> currentLocation() async {
  if (demoMode) return const LatLng(30.1975, 71.4690); // Ghanta Ghar
  try {
    if (!await Geolocator.isLocationServiceEnabled()) return null;
    var p = await Geolocator.checkPermission();
    if (p == LocationPermission.denied) p = await Geolocator.requestPermission();
    if (p == LocationPermission.denied || p == LocationPermission.deniedForever) return null;
    final pos = await Geolocator.getCurrentPosition(
      locationSettings: const LocationSettings(accuracy: LocationAccuracy.high, timeLimit: Duration(seconds: 12)),
    );
    return LatLng(pos.latitude, pos.longitude);
  } catch (_) {
    return null;
  }
}

/// Metres between two points.
double metresBetween(LatLng a, LatLng b) => const Distance().as(LengthUnit.Meter, a, b);

/// Default text for a delivery spot that came from GPS; the rider follows the pin.
const gpsAddressText = 'My current location (GPS pin)'; // sent to the server as the address text, so one fixed wording

bool isGpsAddress(PickedAddress a) => a.text == gpsAddressText;
