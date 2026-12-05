import 'dart:async';

import 'package:flutter_core/flutter_core.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:geolocator/geolocator.dart';
import 'package:latlong2/latlong.dart';

import '../../../app/config.dart';
import '../../../app/providers.dart';
import '../../delivery/data/rider_repository.dart';
import '../../offers/domain/models.dart';

class ShiftState {
  const ShiftState({this.online = false, this.busy = false, this.jobs = const [], this.offer, this.wallet, this.me, this.error});
  final bool online, busy;
  final List<Job> jobs;
  final Offer? offer;
  final RiderWallet? wallet;
  final LatLng? me;
  final String? error;

  ShiftState copy({bool? online, bool? busy, List<Job>? jobs, Offer? offer, bool clearOffer = false, RiderWallet? wallet, LatLng? me, String? error, bool clearError = false}) =>
      ShiftState(
        online: online ?? this.online,
        busy: busy ?? this.busy,
        jobs: jobs ?? this.jobs,
        offer: clearOffer ? null : (offer ?? this.offer),
        wallet: wallet ?? this.wallet,
        me: me ?? this.me,
        error: clearError ? null : (error ?? this.error),
      );
}

/// The rider's shift: online switch, incoming offers, active jobs, GPS sharing.
class ShiftController extends StateNotifier<ShiftState> {
  ShiftController(this._repo, {this.deviceGps = !demoMode}) : super(const ShiftState()) {
    _subs.add(_repo.offers().listen((o) => state = state.copy(offer: o)));
    _subs.add(_repo.revoked().listen((id) {
      if (state.offer?.id == id) state = state.copy(clearOffer: true, error: 'Yeh order kisi aur rider ne le liya ya waqt khatam ho gaya.');
    }));
    refresh();
  }

  final RiderRepository _repo;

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
    if (!await Geolocator.isLocationServiceEnabled()) throw Exception('Phone ki location (GPS) on karein.');
    var p = await Geolocator.checkPermission();
    if (p == LocationPermission.denied) p = await Geolocator.requestPermission();
    if (p == LocationPermission.denied || p == LocationPermission.deniedForever) {
      throw Exception('Location ki ijazat ke baghair orders nahi mil saktay.');
    }
  }

  void _startGps() {
    _stopGps();
    if (!deviceGps) {
      // Demo: rider moves from near the store toward the customer once the job is picked up.
      var t = 0.0;
      _demoGps = Timer.periodic(const Duration(seconds: 1), (_) {
        final job = state.jobs.firstOrNull;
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
    _gps = Geolocator.getPositionStream(locationSettings: const LocationSettings(accuracy: LocationAccuracy.high, distanceFilter: 15))
        .listen((p) {
      final me = LatLng(p.latitude, p.longitude);
      state = state.copy(me: me);
      _repo.sendLocation(me, orderId: state.jobs.firstOrNull?.id);
    });
  }

  void _stopGps() {
    _gps?.cancel();
    _demoGps?.cancel();
  }

  @override
  void dispose() {
    _stopGps();
    for (final s in _subs) {
      s.cancel();
    }
    super.dispose();
  }
}

final shiftProvider = StateNotifierProvider<ShiftController, ShiftState>((ref) => ShiftController(ref.watch(riderRepositoryProvider)));
