import 'dart:async';

import 'package:latlong2/latlong.dart';

/// One GPS fix with the time the phone took it.
class GpsPoint {
  const GpsPoint(this.at, this.pos, {this.orderId});
  final DateTime at;
  final LatLng pos;
  final String? orderId;

  Map<String, dynamic> toJson() => {
        'lat': pos.latitude,
        'lng': pos.longitude,
        'at': at.toUtc().toIso8601String(),
        if (orderId != null) 'orderId': orderId,
      };
}

/// Gets GPS fixes to the server whether the app is open, in the background, or offline for a while.
///
/// * Socket connected: each fix goes live (customer sees the rider move).
/// * Socket down (app in background on a weak network, tunnel, phone sleeping): fixes are queued
///   and uploaded in batches over HTTPS by [flush], oldest first, with their original timestamps.
/// * The queue is capped; when full the oldest points are dropped (only the latest matters for
///   tracking, the trail is a nice-to-have).
class LocationUploader {
  LocationUploader({
    required this.sendLive,
    required this.uploadBatch,
    this.maxQueue = 500,
    this.batchSize = 100,
    DateTime Function()? clock,
  }) : _now = clock ?? DateTime.now;

  /// Returns false when the live channel is not connected.
  final bool Function(GpsPoint p) sendLive;

  /// Throws on a network error; the batch is then kept for the next try.
  final Future<void> Function(List<GpsPoint> batch) uploadBatch;
  final int maxQueue, batchSize;
  final DateTime Function() _now;

  final _queue = <GpsPoint>[];
  bool _flushing = false;

  int get queued => _queue.length;

  /// Notifies the UI when the number of waiting points changes.
  final _changes = StreamController<int>.broadcast();
  Stream<int> get changes => _changes.stream;

  void add(GpsPoint p) {
    // Anything queued must go first, otherwise the server would get points out of order.
    if (_queue.isEmpty && sendLive(p)) return;
    _queue.add(p);
    if (_queue.length > maxQueue) _queue.removeRange(0, _queue.length - maxQueue);
    _notify();
  }

  /// Upload what's waiting. Safe to call often; only one upload runs at a time.
  Future<void> flush() async {
    if (_flushing || _queue.isEmpty) return;
    _flushing = true;
    try {
      // Server ignores points older than 6 h; don't waste data on them.
      final cutoff = _now().subtract(const Duration(hours: 6));
      _queue.removeWhere((p) => p.at.isBefore(cutoff));
      while (_queue.isNotEmpty) {
        final batch = _queue.take(batchSize).toList();
        await uploadBatch(batch);
        _queue.removeRange(0, batch.length);
        _notify();
      }
    } catch (_) {
      // Network still down: keep the points, the next flush retries.
    } finally {
      _flushing = false;
      _notify();
    }
  }

  void _notify() {
    if (!_changes.isClosed) _changes.add(_queue.length);
  }

  void dispose() => _changes.close();
}
