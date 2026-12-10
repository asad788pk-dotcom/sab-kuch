import 'dart:async';
import 'dart:math' as math;

import 'package:flutter_core/flutter_core.dart';
import 'package:latlong2/latlong.dart';

import '../domain/order.dart';

/// A live update pushed by the server while an order is being delivered.
sealed class OrderEvent {}

class RiderMoved extends OrderEvent {
  RiderMoved(this.point);
  final LatLng point;
}

class StatusChanged extends OrderEvent {
  StatusChanged(this.status);
  final OrderStatus status;
}

abstract class OrdersRepository {
  Future<List<OrderSummary>> mine();
  Future<OrderDetail> get(String id);
  Future<void> cancel(String id);

  /// The customer's answer to a pharmacy's change to the bill.
  Future<void> decideChange(String id, String changeId,
      {required bool approve});

  /// Socket updates for one order (rider GPS, status). Empty stream when offline.
  Stream<OrderEvent> live(String id);
}

class ApiOrdersRepository implements OrdersRepository {
  ApiOrdersRepository(this._api, this._socket);
  final ApiClient _api;
  final SocketClient? _socket;

  @override
  Future<List<OrderSummary>> mine() async {
    final r = await _api.dio.get('/orders/mine');
    return [
      for (final o in r.data as List)
        OrderSummary.fromJson(Map<String, dynamic>.from(o as Map))
    ];
  }

  @override
  Future<OrderDetail> get(String id) async {
    final r = await _api.dio.get('/orders/$id');
    // The customer is the only one who receives delivery_otp from this endpoint.
    return OrderDetail.fromJson(Map<String, dynamic>.from(r.data as Map));
  }

  @override
  Future<void> cancel(String id) => _api.dio
      .post('/orders/$id/cancel', data: {'reason': 'customer_cancelled'});

  @override
  Future<void> decideChange(String id, String changeId,
          {required bool approve}) =>
      _api.dio.post(
          '/orders/$id/changes/$changeId/${approve ? 'approve' : 'decline'}');

  @override
  Stream<OrderEvent> live(String id) {
    final s = _socket?.socket;
    if (s == null) return const Stream.empty();
    late final StreamController<OrderEvent> c;
    void onLoc(dynamic p) {
      if (p is Map && p['orderId'] == id)
        c.add(RiderMoved(LatLng(
            (p['lat'] as num).toDouble(), (p['lng'] as num).toDouble())));
    }

    void onStatus(dynamic p) {
      if (p is Map && p['orderId'] == id)
        c.add(StatusChanged(OrderStatus.parse('${p['status']}')));
    }

    void onChange(dynamic p) {
      if (p is Map && p['orderId'] == id)
        c.add(StatusChanged(OrderStatus.placed));
    }

    c = StreamController<OrderEvent>(
      onListen: () {
        _socket!.subscribeOrder(id);
        s.on('order.rider_location', onLoc);
        s.on('order.status', onStatus);
        s.on('order.change_request', onChange);
      },
      onCancel: () {
        s.off('order.rider_location', onLoc);
        s.off('order.status', onStatus);
        s.off('order.change_request', onChange);
        s.emit('order.unsubscribe', {'orderId': id});
      },
    );
    return c.stream;
  }
}

/// Demo mode: plays a whole delivery in about a minute.
class FakeOrdersRepository implements OrdersRepository {
  static const store = LatLng(30.2052, 71.4645); // Ali Medical Store (sample)
  static const drop = LatLng(30.1931, 71.4870); // Gulgasht Colony (sample)
  final _started = <String, DateTime>{};
  final _cancelled = <String>{};

  // seconds -> status
  static const _plan = [
    (0, OrderStatus.placed),
    (5, OrderStatus.accepted),
    (11, OrderStatus.readyForPickup),
    (15, OrderStatus.riderAssigned),
    (24, OrderStatus.pickedUp),
    (58, OrderStatus.delivered),
  ];

  double _t(String id) =>
      DateTime.now()
          .difference(_started.putIfAbsent(id, DateTime.now))
          .inMilliseconds /
      1000;

  OrderStatus _status(String id) {
    if (_cancelled.contains(id)) return OrderStatus.cancelled;
    final t = _t(id);
    return _plan.lastWhere((p) => t >= p.$1).$2;
  }

  LatLng? _rider(String id) {
    final t = _t(id);
    if (t < 15) return null;
    const home = LatLng(30.2101, 71.4561);
    LatLng lerp(LatLng a, LatLng b, double f) => LatLng(
        a.latitude + (b.latitude - a.latitude) * f,
        a.longitude + (b.longitude - a.longitude) * f);
    if (t < 24) return lerp(home, store, (t - 15) / 9);
    final f = math.min(1.0, (t - 24) / 32);
    // a gentle curve so it looks like streets, not a ruler
    final p = lerp(store, drop, f);
    return LatLng(p.latitude + math.sin(f * math.pi) * .0025, p.longitude);
  }

  @override
  Future<List<OrderSummary>> mine() async => [
        for (final id in _started.keys)
          OrderSummary.fromJson({
            'id': id,
            'order_number': 'SK-2291',
            'status': _status(id).api,
            'total_amount': 1266,
            'store_name': 'Ali Medical Store',
            'created_at': _started[id]!.toIso8601String()
          }),
        OrderSummary.fromJson({
          'id': 'old-1',
          'order_number': 'SK-2160',
          'status': 'delivered',
          'total_amount': 860,
          'store_name': 'Shifa Pharmacy',
          'created_at':
              DateTime.now().subtract(const Duration(days: 6)).toIso8601String()
        }),
      ];

  @override
  Future<OrderDetail> get(String id) async {
    await Future<void>.delayed(const Duration(milliseconds: 200));
    final st = id == 'old-1' ? OrderStatus.delivered : _status(id);
    final r = id == 'old-1' ? null : _rider(id);
    return OrderDetail.fromJson({
      'id': id,
      'order_number': id == 'old-1' ? 'SK-2160' : 'SK-2291',
      'status': st.api,
      'total_amount': 1266,
      'delivery_fee': 100,
      'payment_method': 'COD',
      'delivery_otp': st.showsOtp ? '4817' : null,
      'store_name': 'Ali Medical Store',
      'store_phone': '0300 1112233',
      'rider_name': st.index >= OrderStatus.riderAssigned.index &&
              st != OrderStatus.cancelled
          ? 'Bilal Ahmed'
          : null,
      'rider_phone': '0301 4445566',
      'rider_vehicle': 'Honda 125',
      'delivery_address': 'House 12, Street 4, Gulgasht Colony, Multan',
      'drop_lat': drop.latitude,
      'drop_lng': drop.longitude,
      'store_lat': store.latitude,
      'store_lng': store.longitude,
      'rider_lat': r?.latitude,
      'rider_lng': r?.longitude,
      'items': [
        {
          'product_name': 'Augmentin',
          'variant_label': '625mg',
          'quantity': 10,
          'line_total': 620
        },
        {
          'product_name': 'Panadol',
          'variant_label': '500mg',
          'quantity': 10,
          'line_total': 35
        },
        {
          'product_name': 'Omeprazole',
          'variant_label': '20mg',
          'quantity': 14,
          'line_total': 511
        },
      ],
    });
  }

  @override
  Future<void> cancel(String id) async => _cancelled.add(id);

  @override
  Future<void> decideChange(String id, String changeId,
      {required bool approve}) async {
    if (!approve) _cancelled.add(id);
  }

  @override
  Stream<OrderEvent> live(String id) =>
      Stream.periodic(const Duration(seconds: 1), (_) => _rider(id))
          .where((p) => p != null && _status(id) != OrderStatus.delivered)
          .map((p) => RiderMoved(p!));
}
