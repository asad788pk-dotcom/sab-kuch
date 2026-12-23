import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:flutter/widgets.dart' show AppLifecycleListener;

import 'package:flutter_core/flutter_core.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:geolocator/geolocator.dart';
import 'package:latlong2/latlong.dart';

import '../../../app/config.dart';
import '../../../app/providers.dart';
import '../../delivery/data/rider_repository.dart';
import '../../offers/domain/models.dart';
import 'location_uploader.dart';

class ShiftState {
  const ShiftState({this.online = false, this.busy = false, this.jobs = const [], this.offer, this.wallet, this.me, this.error, this.gpsQueued = 0});
  final bool online, busy;

  /// GPS points waiting to be uploaded (socket was down). 0 = customer sees the rider live.
  final int gpsQueued;
  final List<Job> jobs;
  final Offer? offer;
  final RiderWallet? wallet;
  final LatLng? me;
  final String? error;

  ShiftState copy({bool? online, bool? busy, List<Job>? jobs, Offer? offer, bool clearOffer = false, RiderWallet? wallet, LatLng? me, String? error, bool clearError = false, int? gpsQueued}) =>
      ShiftState(
        online: online ?? this.online,
        busy: busy ?? this.busy,
        jobs: jobs ?? this.jobs,
        offer: clearOffer ? null : (offer ?? this.offer),
        wallet: wallet ?? this.wallet,
        me: me ?? this.me,
        error: clearError ? null : (error ?? this.error),
        gpsQueued: gpsQueued ?? this.gpsQueued,
      );
}

/// The rider's shift: online switch, incoming offers, active jobs, GPS sharing.
class ShiftController extends StateNotifier<ShiftState> {
  ShiftController(this._repo, {this.deviceGps = !demoMode && !simGps}) : super(const ShiftState()) {
    _subs.add(_repo.offers().listen((o) => state = state.copy(offer: o)));
    _subs.add(_repo.revoked().listen((id) {
      if (state.offer?.id == id) state = state.copy(clearOffer: true, error: tx('Another rider took this order or the time ran out.', 'یہ آرڈر کسی اور رائیڈر نے لے لیا یا وقت ختم ہو گیا۔'));
    }));
    _subs.add(_repo.moneyChanged().listen((_) => refresh()));
    _uploader = LocationUploader(
      sendLive: (p) => _repo.sendLocation(p.pos, orderId: p.orderId),
      uploadBatch: _repo.uploadLocations,
    );
    _subs.add(_uploader.changes.listen((n) {
      if (mounted && n != state.gpsQueued) state = state.copy(gpsQueued: n);
    }));
    _resume();
  }

  /// App reopened during a shift: carry on (GPS + offers) instead of silently staying offline.
  Future<void> _resume() async {
    await refresh();
    if (mounted && state.wallet?.wasOnline == true && !state.online) await setOnline(true);
  }

  final RiderRepository _repo;
  late final LocationUploader _uploader;
  Timer? _flushTimer;
  AppLifecycleListener? _lifecycle;

  /// false = simulated position (demo and tests), true = phone GPS.
  final bool deviceGps;
  final _subs = <StreamSubscription<dynamic>>[];
  StreamSubscription<Position>? _gps;
  Timer? _demoGps;

  Future<void> refresh() async {
    try {
      final r = await Future.wait([_repo.jobs(), _repo.wallet()]);
      state = state.copy(jobs: r[0] as List<Job>, wallet: r[1] as RiderWallet, clearError: true);
    } catch (e) {
      state = state.copy(error: friendlyError(e));
    }
  }

  Future<void> setOnline(bool on) async {
    state = state.copy(busy: true, clearError: true);
    try {
      if (on && deviceGps) await _ensureGpsPermission();
      await _repo.setOnline(on);
      state = state.copy(online: on, busy: false);
      on ? _startGps() : _stopGps();
    } catch (e) {
      state = state.copy(busy: false, error: e is Exception && '$e'.startsWith('Exception: ') ? '$e'.substring(11) : friendlyError(e));
    }
  }

  Future<void> respond(bool accept) async {
    final o = state.offer;
    if (o == null) return;
    state = state.copy(clearOffer: true, busy: true);
    try {
      await _repo.respond(o.id, accept);
      await refresh();
    } catch (e) {
      state = state.copy(error: friendlyError(e));
    } finally {
      state = state.copy(busy: false);
    }
  }

  void offerExpired() => state = state.copy(clearOffer: true);

  Future<void> pickedUp(Job j) async {
    await _repo.pickedUp(j.id);
    await refresh();
  }

  /// Throws on a wrong OTP so the screen can show the message.
  Future<void> deliver(Job j, String otp) async {
    await _repo.deliver(j.id, otp);
    await refresh();
  }

  Future<void> _ensureGpsPermission() async {
    if (!await Geolocator.isLocationServiceEnabled()) throw Exception(tx("Turn on the phone's location (GPS).", 'فون کی لوکیشن (GPS) آن کریں۔'));
    var p = await Geolocator.checkPermission();
    if (p == LocationPermission.denied) p = await Geolocator.requestPermission();
    if (p == LocationPermission.denied || p == LocationPermission.deniedForever) {
      throw Exception(tx('Orders cannot come without location permission.', 'لوکیشن کی اجازت کے بغیر آرڈر نہیں مل سکتے۔'));
    }
  }

  void _startGps() {
    _stopGps();
    if (!deviceGps) {
      // Demo: rider moves from near the store toward the customer once the job is picked up.
      var t = 0.0;
      var tick = 0;
      if (simGps) _flushTimer = Timer.periodic(const Duration(seconds: 20), (_) => _uploader.flush());
      _demoGps = Timer.periodic(const Duration(seconds: 1), (_) {
        final job = state.jobs.firstOrNull;
        // SIM_GPS: send the simulated point to the server every 5 s, like a phone would.
        if (simGps && tick++ % 5 == 0 && state.me != null) {
          _uploader.add(GpsPoint(DateTime.now(), state.me!, orderId: job?.id));
        }
        if (job == null) {
          state = state.copy(me: const LatLng(30.2090, 71.4590));
          return;
        }
        t = job.pickedUp ? (t + 0.04).clamp(0, 1) : 0;
        final from = job.pickedUp ? job.store : const LatLng(30.2090, 71.4590);
        final to = job.pickedUp ? job.drop : job.store;
        final f = job.pickedUp ? t : 0.6;
        state = state.copy(me: LatLng(from.latitude + (to.latitude - from.latitude) * f, from.longitude + (to.longitude - from.longitude) * f));
      });
      return;
    }
    _gps = Geolocator.getPositionStream(locationSettings: backgroundLocationSettings()).listen((p) {
      final me = LatLng(p.latitude, p.longitude);
      state = state.copy(me: me);
      _uploader.add(GpsPoint(p.timestamp, me, orderId: state.jobs.firstOrNull?.id));
    });
    // Queued points (socket was down) go up every 20 s, and right away when the app comes back.
    _flushTimer = Timer.periodic(const Duration(seconds: 20), (_) => _uploader.flush());
    _lifecycle = AppLifecycleListener(onResume: () {
      _uploader.flush();
      refresh();
    });
  }

  void _stopGps() {
    _gps?.cancel();
    _gps = null;
    _demoGps?.cancel();
    _flushTimer?.cancel();
    _lifecycle?.dispose();
    _lifecycle = null;
    _uploader.flush(); // last try before going offline
  }

  @override
  void dispose() {
    _stopGps();
    for (final s in _subs) {
      s.cancel();
    }
    _uploader.dispose();
    super.dispose();
  }
}

/// GPS that keeps running when the rider locks the phone or switches apps.
///
/// Android: a foreground service with a permanent notification ("SAB KUCH Rider online hai").
/// This only needs the normal while-in-use permission, so no Play Store background-location review.
/// iOS: background location mode (UIBackgroundModes=location) with the blue status-bar indicator.
LocationSettings backgroundLocationSettings() {
  if (kIsWeb) return const LocationSettings(accuracy: LocationAccuracy.high, distanceFilter: 15);
  switch (defaultTargetPlatform) {
    case TargetPlatform.android:
      return AndroidSettings(
        accuracy: LocationAccuracy.high,
        distanceFilter: 15,
        intervalDuration: const Duration(seconds: 5),
        foregroundNotificationConfig: ForegroundNotificationConfig(
          notificationTitle: tx('SAB KUCH Rider is online', 'SAB KUCH رائیڈر آن لائن ہے'),
          notificationText: tx("Your location is being shown to the order's customer", 'آپ کی لوکیشن آرڈر کے کسٹمر کو دکھائی جا رہی ہے'),
          notificationChannelName: tx('Rider location', 'رائیڈر لوکیشن'),
          enableWakeLock: true,
          setOngoing: true,
        ),
      );
    case TargetPlatform.iOS:
      return AppleSettings(
        accuracy: LocationAccuracy.high,
        distanceFilter: 15,
        activityType: ActivityType.automotiveNavigation,
        pauseLocationUpdatesAutomatically: false,
        allowBackgroundLocationUpdates: true,
        showBackgroundLocationIndicator: true,
      );
    default:
      return const LocationSettings(accuracy: LocationAccuracy.high, distanceFilter: 15);
  }
}

final shiftProvider = StateNotifierProvider<ShiftController, ShiftState>((ref) => ShiftController(ref.watch(riderRepositoryProvider)));
