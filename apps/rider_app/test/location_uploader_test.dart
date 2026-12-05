import 'package:flutter_test/flutter_test.dart';
import 'package:latlong2/latlong.dart';
import 'package:rider_app/features/shift/application/location_uploader.dart';

void main() {
  final t0 = DateTime.utc(2026, 12, 5, 10);
  GpsPoint pt(int sec, [double lat = 30.2]) => GpsPoint(t0.add(Duration(seconds: sec)), LatLng(lat, 71.46));

  test('socket up: points go live, nothing queued', () {
    final live = <GpsPoint>[];
    final u = LocationUploader(sendLive: (p) { live.add(p); return true; }, uploadBatch: (_) async {}, clock: () => t0);
    u.add(pt(0));
    u.add(pt(5));
    expect(live.length, 2);
    expect(u.queued, 0);
  });

  test('socket down: queue, keep order, upload in batches when network is back', () async {
    var connected = false, networkUp = false;
    final live = <GpsPoint>[];
    final uploaded = <List<GpsPoint>>[];
    final u = LocationUploader(
      sendLive: (p) { if (connected) live.add(p); return connected; },
      uploadBatch: (b) async { if (!networkUp) throw Exception('offline'); uploaded.add(b); },
      batchSize: 2, clock: () => t0.add(const Duration(minutes: 5)),
    );
    for (var i = 0; i < 5; i++) {
      u.add(pt(i * 5));
    }
    expect(u.queued, 5);

    await u.flush(); // still offline: nothing lost
    expect(u.queued, 5);

    connected = true;
    u.add(pt(30)); // must queue behind the older points, not jump ahead
    expect(live, isEmpty);
    expect(u.queued, 6);

    networkUp = true;
    await u.flush();
    expect(u.queued, 0);
    expect(uploaded.map((b) => b.length), [2, 2, 2]);
    final times = uploaded.expand((b) => b).map((p) => p.at).toList();
    expect(times, [...times]..sort());

    u.add(pt(35)); // queue empty again -> live
    expect(live.length, 1);
  });

  test('queue is capped and stale points are dropped', () async {
    final sent = <GpsPoint>[];
    final u = LocationUploader(
      sendLive: (_) => false, uploadBatch: (b) async => sent.addAll(b),
      maxQueue: 3, clock: () => t0.add(const Duration(hours: 7)),
    );
    u.add(pt(0));
    u.add(GpsPoint(t0.add(const Duration(hours: 6, minutes: 30)), const LatLng(1, 1)));
    u.add(GpsPoint(t0.add(const Duration(hours: 6, minutes: 31)), const LatLng(2, 2)));
    u.add(GpsPoint(t0.add(const Duration(hours: 6, minutes: 32)), const LatLng(3, 3)));
    expect(u.queued, 3); // oldest dropped by the cap
    await u.flush();
    expect(sent.map((p) => p.pos.latitude), [1, 2, 3]);
    expect(sent.first.toJson()['at'], '2026-12-05T16:30:00.000Z');
  });
}
