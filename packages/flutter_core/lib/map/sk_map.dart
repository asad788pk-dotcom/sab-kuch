import 'package:flutter/material.dart';
import 'package:flutter_map/flutter_map.dart';
import 'package:latlong2/latlong.dart';

import '../theme/app_theme.dart';

/// One map widget for the whole app.
/// Live builds draw OpenStreetMap tiles (no API key needed); demo builds draw a plain
/// street grid instead, because the demo page cannot load map tiles from the internet.
class SkMap extends StatelessWidget {
  /// Set once at app start: true draws the offline street grid instead of OSM tiles.
  static bool demoTiles = false;

  const SkMap({
    super.key,
    required this.center,
    this.zoom = 14,
    this.markers = const [],
    this.route = const [],
    this.controller,
    this.onMoved,
    this.interactive = true,
    this.onReady,
  });

  final LatLng center;
  final double zoom;
  final List<Marker> markers;
  final List<LatLng> route;
  final MapController? controller;
  final void Function(LatLng center)? onMoved;
  final bool interactive;
  final VoidCallback? onReady;

  @override
  Widget build(BuildContext context) {
    return FlutterMap(
      mapController: controller,
      options: MapOptions(
        initialCenter: center,
        initialZoom: zoom,
        backgroundColor: const Color(0xFFEEF0E6),
        interactionOptions: InteractionOptions(flags: interactive ? InteractiveFlag.all & ~InteractiveFlag.rotate : InteractiveFlag.none),
        onMapReady: onReady,
        onPositionChanged: onMoved == null ? null : (cam, _) => onMoved!(cam.center),
      ),
      children: [
        if (demoTiles)
          const _StreetGrid()
        else
          TileLayer(
            urlTemplate: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
            userAgentPackageName: 'pk.sabkuch.app',
          ),
        if (route.length > 1)
          PolylineLayer(polylines: [
            Polyline(points: route, strokeWidth: 5, color: SkColors.brand, pattern: StrokePattern.dashed(segments: const [4, 10])),
          ]),
        MarkerLayer(markers: markers),
        if (!demoTiles)
          const Align(
            alignment: Alignment.bottomRight,
            child: ColoredBox(
              color: Color(0xCCFFFFFF),
              child: Padding(padding: EdgeInsets.all(3), child: Text('© OpenStreetMap contributors', style: TextStyle(fontSize: 11))),
            ),
          ),
      ],
    );
  }
}

/// Map pins used across the app.
Marker skPin(LatLng p, {required IconData icon, required Color color, double size = 40}) => Marker(
      point: p,
      width: size,
      height: size,
      child: DecoratedBox(
        decoration: BoxDecoration(color: color, shape: BoxShape.circle, border: Border.all(color: Colors.white, width: 3),
            boxShadow: const [BoxShadow(color: Colors.black26, blurRadius: 6, offset: Offset(0, 2))]),
        child: Icon(icon, color: Colors.white, size: size * .5),
      ),
    );

class _StreetGrid extends StatelessWidget {
  const _StreetGrid();
  @override
  Widget build(BuildContext context) => const IgnorePointer(child: CustomPaint(painter: _GridPainter(), size: Size.infinite));
}

class _GridPainter extends CustomPainter {
  const _GridPainter();
  @override
  void paint(Canvas canvas, Size size) {
    final road = Paint()
      ..color = const Color(0xFFDADDCC)
      ..strokeWidth = 12;
    final small = Paint()
      ..color = const Color(0xFFE3E6D8)
      ..strokeWidth = 5;
    for (double y = 30; y < size.height; y += 70) {
      canvas.drawLine(Offset(0, y), Offset(size.width, y + 18), y % 140 < 70 ? road : small);
    }
    for (double x = 40; x < size.width; x += 90) {
      canvas.drawLine(Offset(x, 0), Offset(x - 22, size.height), x % 180 < 90 ? road : small);
    }
    canvas.drawCircle(Offset(size.width * .78, size.height * .25), 34, Paint()..color = const Color(0xFFCFE3C3));
  }

  @override
  bool shouldRepaint(covariant CustomPainter oldDelegate) => false;
}
