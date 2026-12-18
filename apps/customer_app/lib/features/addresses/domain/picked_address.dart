import 'package:latlong2/latlong.dart';

/// Where the customer wants delivery: a map point plus the house/street text the rider reads.
class PickedAddress {
  const PickedAddress({required this.point, required this.text});
  final LatLng point;
  final String text;
}

/// Multan city centre (Ghanta Ghar); the map opens here until the customer picks a spot.
const multanCentre = LatLng(30.1968, 71.4782);

/// How far from the city centre the phone may be and still count as "in the city".
/// Further than this (another city, abroad) the phone's GPS is never used as the delivery spot:
/// the customer picks the delivery address in the city, like every delivery app.
const serviceAreaMetres = 40000.0;

bool inServiceArea(LatLng p) => const Distance().as(LengthUnit.Meter, multanCentre, p) <= serviceAreaMetres;

/// Well-known Multan areas (approximate centre points), to jump the map without GPS.
const multanAreas = <(String, LatLng)>[
  ('Gulgasht Colony', LatLng(30.2170, 71.4830)),
  ('Bosan Road', LatLng(30.2280, 71.4890)),
  ('Shah Rukn-e-Alam', LatLng(30.2050, 71.4950)),
  ('Nishtar Road', LatLng(30.2040, 71.4470)),
  ('Ghanta Ghar / Hussain Agahi', LatLng(30.1975, 71.4690)),
  ('Cantt', LatLng(30.1830, 71.4400)),
  ('Mumtazabad', LatLng(30.1680, 71.4930)),
  ('New Multan', LatLng(30.2140, 71.4560)),
  ('Model Town', LatLng(30.2240, 71.4700)),
  ('BZU / Zakariya Town', LatLng(30.2600, 71.5110)),
];
