import 'package:latlong2/latlong.dart';

/// Where the customer wants delivery: a map point plus the house/street text the rider reads.
class PickedAddress {
  const PickedAddress({required this.point, required this.text});
  final LatLng point;
  final String text;
}

/// Multan city centre (Ghanta Ghar); the map opens here until the customer picks a spot.
const multanCentre = LatLng(30.1968, 71.4782);
