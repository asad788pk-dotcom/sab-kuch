import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_core/flutter_core.dart';
import 'package:flutter_map/flutter_map.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:latlong2/latlong.dart';

import '../../../app/providers.dart';
import '../../addresses/domain/picked_address.dart';
import '../../pharmacy_rx/domain/models.dart' show rupees;
import '../data/orders_repository.dart';
import '../domain/order.dart';

/// Live order screen: map with store, rider and home; steps; delivery OTP.
/// Rider GPS arrives over the socket; the order itself refreshes every 5 seconds.
class OrderTrackingScreen extends ConsumerStatefulWidget {
  const OrderTrackingScreen({super.key, required this.orderId, this.justPlaced = false});
  final String orderId;
  final bool justPlaced;
  @override
  ConsumerState<OrderTrackingScreen> createState() => _OrderTrackingScreenState();
}

class _OrderTrackingScreenState extends ConsumerState<OrderTrackingScreen> {
  OrderDetail? _o;
  LatLng? _rider;
  String? _error;
  Timer? _poll;
  StreamSubscription<OrderEvent>? _live;
  final _map = MapController();
  bool _mapReady = false;

  @override
  void initState() {
    super.initState();
    _load();
    _poll = Timer.periodic(const Duration(seconds: 5), (_) => _load());
    _live = ref.read(ordersRepositoryProvider).live(widget.orderId).listen((e) {
      if (!mounted) return;
      switch (e) {
        case RiderMoved(:final point):
          setState(() => _rider = point);
        case StatusChanged():
          _load();
      }
    });
  }

  @override
  void dispose() {
    _poll?.cancel();
    _live?.cancel();
    super.dispose();
  }

  Future<void> _load() async {
    try {
      final o = await ref.read(ordersRepositoryProvider).get(widget.orderId);
      if (!mounted) return;
      setState(() {
        _o = o;
        _rider = o.rider ?? _rider;
        _error = null;
      });
      if (o.status.isClosed) {
        _poll?.cancel();
        _live?.cancel();
      }
      _fit();
    } catch (e) {
      if (mounted) setState(() => _error = friendlyError(e));
    }
  }

  void _fit() {
    final o = _o;
    if (o == null || !_mapReady) return;
    final pts = [o.store, o.drop, _rider].whereType<LatLng>().toList();
    if (pts.length < 2) return;
    _map.fitCamera(CameraFit.coordinates(coordinates: pts, padding: const EdgeInsets.fromLTRB(48, 48, 48, 48)));
  }

  Future<void> _cancel() async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (c) => AlertDialog(
        title: const Text('Order cancel karein?'),
        content: const Text('Pharmacy ne abhi order qabool nahi kiya, is liye cancel ho sakta hai.'),
        actions: [
          TextButton(onPressed: () => c.pop(false), child: const Text('Nahi')),
          FilledButton(onPressed: () => c.pop(true), child: const Text('Haan, cancel')),
        ],
      ),
    );
    if (ok != true) return;
    try {
      await ref.read(ordersRepositoryProvider).cancel(widget.orderId);
      await _load();
    } catch (e) {
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(friendlyError(e))));
    }
  }

  /// Dashed line the rider still has to ride.
  List<LatLng> _route(OrderDetail o) => switch (o.status) {
        OrderStatus.riderAssigned => [_rider, o.store, o.drop],
        OrderStatus.pickedUp => [_rider, o.drop],
        _ when o.status.isClosed => const <LatLng?>[],
        _ => [o.store, o.drop],
      }.whereType<LatLng>().toList();

  @override
  Widget build(BuildContext context) {
    final o = _o;
    final t = Theme.of(context).textTheme;
    return Scaffold(
      appBar: AppBar(
        title: Text(o == null ? 'Order' : 'Order #${o.number}'),
        leading: IconButton(icon: const Icon(Icons.arrow_back), onPressed: () => context.canPop() ? context.pop() : context.go('/')),
      ),
      body: o == null
          ? Center(child: _error != null ? Text(_error!) : const CircularProgressIndicator())
          : ListView(padding: const EdgeInsets.fromLTRB(16, 0, 16, 24), children: [
              if (widget.justPlaced && o.status == OrderStatus.placed)
                const Card(
                  color: SkColors.okBg,
                  child: ListTile(
                    leading: Icon(Icons.check_circle, color: SkColors.ok, size: 32),
                    title: Text('Order lag gaya!', style: TextStyle(fontWeight: FontWeight.w800)),
                    subtitle: Text('Pharmacy ko bhej diya gaya hai.'),
                  ),
                ),
              Text(o.status.label, style: t.headlineSmall!.copyWith(fontWeight: FontWeight.w900)),
              const SizedBox(height: 10),
              if (o.timerDue != null && o.timerLabel != null && !o.status.isClosed)
                LiveCountdown(key: ValueKey('${o.status}'), label: o.timerLabel!, due: o.timerDue!, start: o.timerStart),
              if (o.drop != null)
                ClipRRect(
                  borderRadius: BorderRadius.circular(16),
                  child: SizedBox(
                    height: 260,
                    child: SkMap(
                      controller: _map,
                      center: o.drop ?? multanCentre,
                      zoom: 13.5,
                      interactive: true,
                      route: _route(o),
                      onReady: () {
                        _mapReady = true;
                        _fit();
                      },
                      markers: [
                        if (o.store != null) skPin(o.store!, icon: Icons.local_pharmacy, color: SkColors.plum),
                        skPin(o.drop!, icon: Icons.home, color: SkColors.ok),
                        if (_rider != null && !o.status.isClosed) skPin(_rider!, icon: Icons.two_wheeler, color: SkColors.brand, size: 46),
                      ],
                    ),
                  ),
                ),
              if (o.status.showsOtp && o.otp != null)
                Card(
                  child: Padding(
                    padding: const EdgeInsets.all(14),
                    child: Column(children: [
                      const Text('Darwazay par yeh code rider ko batayein'),
                      const SizedBox(height: 8),
                      Row(mainAxisAlignment: MainAxisAlignment.center, children: [
                        for (final d in o.otp!.split(''))
                          Container(
                            margin: const EdgeInsets.symmetric(horizontal: 4),
                            width: 52,
                            height: 60,
                            alignment: Alignment.center,
                            decoration: BoxDecoration(border: Border.all(color: SkColors.brand, width: 2), borderRadius: BorderRadius.circular(12)),
                            child: Text(d, style: const TextStyle(fontSize: 28, fontWeight: FontWeight.w900)),
                          ),
                      ]),
                      const SizedBox(height: 6),
                      const Text('Code sirf dawai haath mein milne par batayein.', style: TextStyle(color: Colors.black54, fontSize: 13)),
                    ]),
                  ),
                ),
              if (o.riderName != null && !o.status.isClosed)
                Card(
                  child: ListTile(
                    leading: const CircleAvatar(backgroundColor: SkColors.brand, child: Icon(Icons.two_wheeler, color: Colors.white)),
                    title: Text(o.riderName!, style: const TextStyle(fontWeight: FontWeight.w700)),
                    subtitle: Text([o.riderVehicle, o.riderPhone].whereType<String>().join(' · ')),
                  ),
                ),
              Card(
                child: Padding(
                  padding: const EdgeInsets.all(14),
                  child: Column(children: [
                    for (final s in OrderStatus.journey) _Step(label: s.label, done: !o.status.isClosed ? s.index < o.status.index : o.status == OrderStatus.delivered, now: s == o.status),
                    if (o.status == OrderStatus.cancelled || o.status == OrderStatus.rejected)
                      _Step(label: o.status.label, done: false, now: true),
                  ]),
                ),
              ),
              Card(
                child: Padding(
                  padding: const EdgeInsets.all(14),
                  child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Text(o.storeName, style: const TextStyle(fontWeight: FontWeight.w800)),
                    Text(o.address, style: const TextStyle(color: Colors.black54)),
                    const Divider(),
                    for (final i in o.items)
                      Row(children: [Expanded(child: Text('${i.name} × ${i.quantity}')), Text(rupees(i.lineTotal))]),
                    Row(children: [const Expanded(child: Text('Delivery')), Text(rupees(o.deliveryFee))]),
                    const Divider(),
                    Row(children: [
                      Expanded(child: Text('Kul (${o.paymentMethod == 'COD' ? 'ghar par cash' : o.paymentMethod})', style: const TextStyle(fontWeight: FontWeight.w800))),
                      Text(rupees(o.total), style: const TextStyle(fontWeight: FontWeight.w800)),
                    ]),
                  ]),
                ),
              ),
              if (o.status == OrderStatus.placed || o.status == OrderStatus.pendingPayment) ...[
                const SizedBox(height: 8),
                OutlinedButton(onPressed: _cancel, child: const Text('Order cancel karein')),
              ],
              if (o.status == OrderStatus.delivered) ...[
                const SizedBox(height: 8),
                FilledButton(onPressed: () => context.go('/'), child: const Text('Shukriya! Home par wapas')),
              ],
            ]),
    );
  }
}

class _Step extends StatelessWidget {
  const _Step({required this.label, required this.done, required this.now});
  final String label;
  final bool done, now;
  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.symmetric(vertical: 4),
        child: Row(children: [
          Icon(done ? Icons.check_circle : (now ? Icons.radio_button_checked : Icons.radio_button_unchecked),
              color: done ? SkColors.ok : (now ? SkColors.brand : Colors.black26)),
          const SizedBox(width: 10),
          Expanded(child: Text(label, style: TextStyle(color: done || now ? Colors.black87 : Colors.black38, fontWeight: now ? FontWeight.w700 : null))),
        ]),
      );
}
