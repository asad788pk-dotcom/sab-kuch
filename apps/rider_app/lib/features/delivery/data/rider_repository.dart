import 'dart:async';

import 'package:flutter_core/flutter_core.dart';
import 'package:latlong2/latlong.dart';

import '../../offers/domain/models.dart';
import '../../shift/application/location_uploader.dart';

abstract class RiderRepository {
  Future<void> setOnline(bool online);
  Future<List<Job>> jobs();
  Future<void> respond(String offerId, bool accept);
  Future<void> pickedUp(String orderId);
  Future<void> deliver(String orderId, String otp);
  Future<RiderWallet> wallet();

  /// New job offers pushed by the server.
  Stream<Offer> offers();

  /// Offers withdrawn (taken by someone else, or expired).
  Stream<String> revoked();

  /// Money news: the office approved / turned down money sent, changed the money mode, or the advance balance ran low.
  Stream<void> moneyChanged();

  /// Live GPS over the socket. Returns false when the socket is not connected.
  bool sendLocation(LatLng p, {String? orderId});

  /// Points collected while the socket was down (background, weak signal). Throws on network error.
  Future<void> uploadLocations(List<GpsPoint> points);
}

class ApiRiderRepository implements RiderRepository {
  ApiRiderRepository(this._api, this._socket);
  final ApiClient _api;
  final SocketClient? _socket;

  @override
  Future<void> setOnline(bool online) async {
    await _api.dio.post('/rider/online', data: {'online': online});
    _socket?.socket?.emit('rider.online', {'online': online});
  }

  @override
  Future<List<Job>> jobs() async {
    final r = await _api.dio.get('/rider/jobs');
    return [for (final j in r.data as List) Job.fromJson(Map<String, dynamic>.from(j as Map))];
  }

  @override
  Future<void> respond(String offerId, bool accept) => _api.dio.post('/rider/offers/$offerId/respond', data: {'accept': accept});

  @override
  Future<void> pickedUp(String orderId) => _api.dio.post('/rider/orders/$orderId/picked-up');

  @override
  Future<void> deliver(String orderId, String otp) => _api.dio.post('/rider/orders/$orderId/deliver', data: {'otp': otp});

  @override
  Future<RiderWallet> wallet() async {
    final r = await _api.dio.get('/rider/wallet');
    return RiderWallet.fromJson(Map<String, dynamic>.from(r.data as Map));
  }

  Stream<T> _on<T>(String event, T Function(Map<String, dynamic>) map) {
    final s = _socket?.socket;
    if (s == null) return const Stream.empty();
    late final StreamController<T> c;
    void h(dynamic p) {
      if (p is Map) c.add(map(Map<String, dynamic>.from(p)));
    }

    c = StreamController<T>.broadcast(onListen: () => s.on(event, h), onCancel: () => s.off(event, h));
    return c.stream;
  }

  @override
  Stream<Offer> offers() => _on('dispatch.offer', Offer.fromJson);

  @override
  Stream<String> revoked() => _on('dispatch.offer_revoked', (m) => m['offerId'] as String);

  @override
  Stream<void> moneyChanged() {
    final a = _on('rider.money', (_) {}), b = _on('rider.balance_low', (_) {});
    final subs = <StreamSubscription<void>>[];
    late final StreamController<void> c;
    c = StreamController<void>.broadcast(
      onListen: () => subs..add(a.listen(c.add))..add(b.listen(c.add)),
      onCancel: () { for (final s in subs) { s.cancel(); } subs.clear(); },
    );
    return c.stream;
  }

  @override
  bool sendLocation(LatLng p, {String? orderId}) {
    final s = _socket;
    if (s == null || !s.connected) return false;
    s.sendRiderLocation(p.latitude, p.longitude, orderId: orderId);
    return true;
  }

  @override
  Future<void> uploadLocations(List<GpsPoint> points) =>
      _api.dio.post('/rider/location', data: {'points': [for (final p in points) p.toJson()]});
}

/// Demo mode: an offer arrives a few seconds after going online; OTP is 4817.
class FakeRiderRepository implements RiderRepository {
  static const _store = LatLng(30.2052, 71.4645);
  static const _drop = LatLng(30.1931, 71.4870);
  final _offers = StreamController<Offer>.broadcast();
  Timer? _next;
  bool _online = false;
  var _n = 0;
  final _jobs = <String, Map<String, dynamic>>{};
  double _cash = 1340, _earned = 480;

  @override
  Future<void> setOnline(bool online) async {
    await Future<void>.delayed(const Duration(milliseconds: 300));
    _online = online;
    _next?.cancel();
    if (online && _jobs.isEmpty) _scheduleOffer(const Duration(seconds: 4));
  }

  void _scheduleOffer(Duration after) {
    _next = Timer(after, () {
      if (!_online) return;
      _n++;
      _offers.add(Offer.fromJson({
        'offerId': 'offer-$_n', 'orderId': 'order-$_n', 'storeName': 'Ali Medical Store',
        'storeLat': _store.latitude, 'storeLng': _store.longitude, 'dropLat': _drop.latitude, 'dropLng': _drop.longitude,
        'distanceToStoreM': 900, 'codAmount': 1266, 'riderFee': 112, 'ttlSec': 30,
      }));
    });
  }

  @override
  Future<List<Job>> jobs() async => [for (final j in _jobs.values) Job.fromJson(j)];

  @override
  Future<void> respond(String offerId, bool accept) async {
    await Future<void>.delayed(const Duration(milliseconds: 400));
    final n = offerId.split('-').last;
    if (!accept) return _scheduleOffer(const Duration(seconds: 8));
    _jobs['order-$n'] = {
      'id': 'order-$n', 'order_number': 'SK-229$n', 'status': 'rider_assigned', 'payment_method': 'COD', 'total_amount': 1266,
      'rider_fee': 112, 'delivery_address': 'House 12, Street 4, Gulgasht Colony, Multan', 'drop_lat': _drop.latitude, 'drop_lng': _drop.longitude,
      'store_name': 'Ali Medical Store', 'store_address': 'Nishtar Road, Multan',
      'store_lat': _store.latitude, 'store_lng': _store.longitude, 'item_count': 3, 'delivery_otp_attempts': 0,
      'timer_started_at': DateTime.now().toIso8601String(), 'timer_due_at': DateTime.now().add(const Duration(minutes: 10)).toIso8601String(),
    };
  }

  @override
  Future<void> pickedUp(String orderId) async {
    await Future<void>.delayed(const Duration(milliseconds: 400));
    _jobs[orderId]!
      ..['status'] = 'picked_up'
      ..['timer_started_at'] = DateTime.now().toIso8601String()
      ..['timer_due_at'] = DateTime.now().add(const Duration(minutes: 12)).toIso8601String();
  }

  @override
  Future<void> deliver(String orderId, String otp) async {
    await Future<void>.delayed(const Duration(milliseconds: 500));
    if (otp != '4817') {
      final j = _jobs[orderId]!;
      final tries = ((j['delivery_otp_attempts'] as int?) ?? 0) + 1;
      j['delivery_otp_attempts'] = tries;
      throw Exception(tries >= 5 ? tx('Too many wrong codes. Contact support.', 'بہت دفعہ غلط کوڈ۔ سپورٹ سے رابطہ کریں۔') : tx('Wrong code. ${5 - tries} tries left.', 'غلط کوڈ۔ ${5 - tries} کوششیں باقی۔'));
    }
    final j = _jobs.remove(orderId)!;
    _cash += (j['total_amount'] as num).toDouble();
    _earned += (j['rider_fee'] as num).toDouble();
    if (_online) _scheduleOffer(const Duration(seconds: 10));
  }

  @override
  Future<RiderWallet> wallet() async => RiderWallet.fromJson({'cash_in_hand': _cash, 'cod_limit': 10000, 'balance': _earned - _cash});

  @override
  Stream<Offer> offers() => _offers.stream;

  @override
  Stream<String> revoked() => const Stream.empty();

  @override
  Stream<void> moneyChanged() => const Stream.empty();

  @override
  bool sendLocation(LatLng p, {String? orderId}) => true;

  @override
  Future<void> uploadLocations(List<GpsPoint> points) async {}
}
