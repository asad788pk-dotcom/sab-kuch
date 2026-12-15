import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_core/flutter_core.dart';
import 'package:flutter_map/flutter_map.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:latlong2/latlong.dart';

import '../../../app/providers.dart';
import '../../alerts/answer_bell.dart';
import '../../addresses/domain/picked_address.dart';
import '../../pharmacy_rx/domain/models.dart' show rupees;
import '../../photos/photo_chat.dart';
import '../data/orders_repository.dart';
import '../domain/order.dart';

/// Live order screen: map with store, rider and home; steps; delivery OTP.
/// Rider GPS arrives over the socket; the order itself refreshes every 5 seconds.
class OrderTrackingScreen extends ConsumerStatefulWidget {
  const OrderTrackingScreen(
      {super.key, required this.orderId, this.justPlaced = false});
  final String orderId;
  final bool justPlaced;
  @override
  ConsumerState<OrderTrackingScreen> createState() =>
      _OrderTrackingScreenState();
}

class _OrderTrackingScreenState extends ConsumerState<OrderTrackingScreen> {
  OrderDetail? _o;
  LatLng? _rider;
  String? _error;
  Timer? _poll;
  StreamSubscription<OrderEvent>? _live;
  final _map = MapController();
  bool _mapReady = false;

  /// A changed bill on this order rings everywhere else; here, where it can be answered, the bell is quiet.
  late final AnswerBell _bell = ref.read(answerBellProvider.notifier);
  String get _screenKey => 'o:${widget.orderId}';

  @override
  void initState() {
    super.initState();
    // After this frame: a provider must not change while the screen is being built.
    Future.microtask(() => _bell.view(_screenKey));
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
    final k = _screenKey;
    Future.microtask(() => _bell.unview(k));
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
      // Zoom to fit only when the map opens or the step changes, so a customer who zoomed in keeps their view.
      if (_fittedFor != o.status) _fit();
    } catch (e) {
      if (mounted) setState(() => _error = friendlyError(e));
    }
  }

  OrderStatus? _fittedFor;

  void _fit() {
    final o = _o;
    if (o == null || !_mapReady) return;
    final pts = [o.store, o.drop, _rider].whereType<LatLng>().toList();
    if (pts.length < 2) return;
    _fittedFor = o.status;
    _map.fitCamera(CameraFit.coordinates(
        coordinates: pts, padding: const EdgeInsets.fromLTRB(48, 48, 48, 48)));
  }

  Future<void> _cancel() async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (c) => AlertDialog(
        title: const Text('Order cancel karein?'),
        content: const Text(
            'Dukaan ne abhi order qabool nahi kiya, is liye cancel ho sakta hai.'),
        actions: [
          TextButton(onPressed: () => c.pop(false), child: const Text('Nahi')),
          FilledButton(
              onPressed: () => c.pop(true), child: const Text('Haan, cancel')),
        ],
      ),
    );
    if (ok != true) return;
    try {
      await ref.read(ordersRepositoryProvider).cancel(widget.orderId);
      await _load();
    } catch (e) {
      if (mounted)
        ScaffoldMessenger.of(context)
            .showSnackBar(SnackBar(content: Text(friendlyError(e))));
    }
  }

  Future<void> _decide(BillChange ch, bool approve) async {
    if (!approve) {
      final ok = await showDialog<bool>(
        context: context,
        builder: (c) => AlertDialog(
          title: const Text('Naya bill nahi chahiye?'),
          content: const Text(
              'Order cancel ho jayega. Aap dobara nuskha bhej sakte hain.'),
          actions: [
            TextButton(
                onPressed: () => c.pop(false), child: const Text('Wapis')),
            FilledButton(
                onPressed: () => c.pop(true),
                child: const Text('Haan, cancel')),
          ],
        ),
      );
      if (ok != true) return;
    }
    try {
      await ref
          .read(ordersRepositoryProvider)
          .decideChange(widget.orderId, ch.id, approve: approve);
      _bell.refresh();
      await _load();
    } catch (e) {
      if (mounted)
        ScaffoldMessenger.of(context)
            .showSnackBar(SnackBar(content: Text(friendlyError(e))));
    }
  }

  /// Dashed line the rider still has to ride.
  List<LatLng> _route(OrderDetail o) => switch (o.status) {
        OrderStatus.riderAssigned => [_rider, o.store, o.drop],
        OrderStatus.pickedUp => [_rider, o.drop],
        _ when o.status.isClosed => const <LatLng?>[],
        _ => [o.store, o.drop],
      }
          .whereType<LatLng>()
          .toList();

  @override
  Widget build(BuildContext context) {
    final o = _o;
    final t = Theme.of(context).textTheme;
    return Scaffold(
      appBar: AppBar(
        title: Text(o == null ? 'Order' : 'Order #${o.number}'),
        leading: IconButton(
            icon: const Icon(Icons.arrow_back),
            onPressed: () =>
                context.canPop() ? context.pop() : context.go('/')),
      ),
      body: o == null
          ? Center(
              child: _error != null
                  ? Text(_error!)
                  : const CircularProgressIndicator())
          : ListView(
              padding: const EdgeInsets.fromLTRB(16, 0, 16, 24),
              children: [
                  if (widget.justPlaced && o.status == OrderStatus.placed)
                    Card(
                      color: SkColors.okBg,
                      child: ListTile(
                        leading: const Icon(Icons.check_circle,
                            color: SkColors.ok, size: 32),
                        title: const Text('Order lag gaya!',
                            style: TextStyle(fontWeight: FontWeight.w800)),
                        subtitle: Text(o.isMedicine
                            ? 'Pharmacy ko bhej diya gaya hai.'
                            : 'Dukaan ko bhej diya gaya hai.'),
                      ),
                    ),
                  Text(o.status.label,
                      style: t.headlineSmall!
                          .copyWith(fontWeight: FontWeight.w900)),
                  if (o.status == OrderStatus.rejected &&
                      o.cancelReason != null)
                    Padding(
                        padding: const EdgeInsets.only(top: 4),
                        child: Text(o.cancelReason!,
                            style: const TextStyle(color: Colors.black54))),
                  const SizedBox(height: 10),
                  if ((o.customerNotice ?? '').isNotEmpty)
                    Card(
                      color: Colors.amber.shade50,
                      shape: RoundedRectangleBorder(
                          borderRadius: BorderRadius.circular(14),
                          side: BorderSide(color: Colors.amber.shade300)),
                      child: Padding(
                        padding: const EdgeInsets.all(14),
                        child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text('Barhayi hui dawai poori maujood nahi',
                                  style: TextStyle(
                                      fontWeight: FontWeight.w800,
                                      color: Colors.amber.shade900)),
                              const SizedBox(height: 6),
                              Text(o.customerNotice!),
                              const SizedBox(height: 6),
                              const Text(
                                  'Baqi dawai pharmacy bhej rahi hai. Aap ko sirf naye bill ke paisay dene hain.',
                                  style: TextStyle(color: Colors.black54)),
                            ]),
                      ),
                    ),
                  if (o.pendingChange != null && o.status == OrderStatus.placed)
                    _ChangeCard(
                        change: o.pendingChange!,
                        deliveryFee: o.deliveryFee,
                        onDecide: (a) => _decide(o.pendingChange!, a)),
                  if (o.timerDue != null &&
                      o.timerLabel != null &&
                      !o.status.isClosed)
                    LiveCountdown(
                        key: ValueKey('${o.status}'),
                        label: o.timerLabel!,
                        due: o.timerDue!,
                        start: o.timerStart),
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
                            if (o.store != null)
                              skPin(o.store!,
                                  icon: o.isMedicine
                                      ? Icons.local_pharmacy
                                      : Icons.storefront,
                                  color: SkColors.plum),
                            skPin(o.drop!,
                                icon: Icons.home, color: SkColors.ok),
                            if (_rider != null && !o.status.isClosed)
                              skPin(_rider!,
                                  icon: Icons.two_wheeler,
                                  color: SkColors.brand,
                                  size: 46),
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
                          Row(
                              mainAxisAlignment: MainAxisAlignment.center,
                              children: [
                                for (final d in o.otp!.split(''))
                                  Container(
                                    margin: const EdgeInsets.symmetric(
                                        horizontal: 4),
                                    width: 52,
                                    height: 60,
                                    alignment: Alignment.center,
                                    decoration: BoxDecoration(
                                        border: Border.all(
                                            color: SkColors.brand, width: 2),
                                        borderRadius:
                                            BorderRadius.circular(12)),
                                    child: Text(d,
                                        style: const TextStyle(
                                            fontSize: 28,
                                            fontWeight: FontWeight.w900)),
                                  ),
                              ]),
                          const SizedBox(height: 6),
                          Text(
                              o.isMedicine
                                  ? 'Code sirf dawai haath mein milne par batayein.'
                                  : 'Code sirf saman haath mein milne par batayein.',
                              style: TextStyle(
                                  color: Colors.black54, fontSize: 13)),
                          const SizedBox(height: 10),
                          const Align(
                            alignment: Alignment.centerLeft,
                            child: Text('Code batane se pehle check karein:',
                                style: TextStyle(fontWeight: FontWeight.w700)),
                          ),
                          for (final t in o.isMedicine
                              ? const [
                                  'Packet band (sealed) hai',
                                  'Dawaiyan bill ke mutabiq hain',
                                  'Expiry date sahi hai',
                                ]
                              : const [
                                  'Packet band (sealed) hai',
                                  'Saman bill ke mutabiq hai',
                                  'Koi cheez tooti ya kharab nahi',
                                ])
                            Padding(
                              padding: const EdgeInsets.only(top: 4),
                              child: Row(children: [
                                const Icon(Icons.check_circle_outline,
                                    size: 18, color: SkColors.ok),
                                const SizedBox(width: 6),
                                Expanded(child: Text(t)),
                              ]),
                            ),
                          if (o.paymentMethod.toUpperCase() == 'COD') ...[
                            const SizedBox(height: 10),
                            Container(
                              width: double.infinity,
                              padding: const EdgeInsets.all(10),
                              decoration: BoxDecoration(
                                  color: const Color(0xFFE9F7EF),
                                  borderRadius: BorderRadius.circular(10)),
                              child: Text(
                                  'Rider ko cash dein: Rs ${o.total.toStringAsFixed(0)}',
                                  textAlign: TextAlign.center,
                                  style: const TextStyle(
                                      fontWeight: FontWeight.w800,
                                      fontSize: 16)),
                            ),
                          ],
                          const SizedBox(height: 10),
                          Container(
                            width: double.infinity,
                            padding: const EdgeInsets.all(10),
                            decoration: BoxDecoration(
                                color: const Color(0xFFFFF4E5),
                                borderRadius: BorderRadius.circular(10)),
                            child: const Row(children: [
                              Icon(Icons.warning_amber_rounded,
                                  size: 18, color: Color(0xFFB25E00)),
                              SizedBox(width: 6),
                              Expanded(
                                child: Text(
                                    'SAB KUCH kabhi phone ya SMS par yeh code nahi maangta.',
                                    style: TextStyle(
                                        color: Color(0xFFB25E00),
                                        fontSize: 13)),
                              ),
                            ]),
                          ),
                        ]),
                      ),
                    ),
                  if (o.riderName != null && !o.status.isClosed)
                    Card(
                      child: ListTile(
                        leading: const CircleAvatar(
                            backgroundColor: SkColors.brand,
                            child:
                                Icon(Icons.two_wheeler, color: Colors.white)),
                        title: Text(o.riderName!,
                            style:
                                const TextStyle(fontWeight: FontWeight.w700)),
                        subtitle: Text([o.riderVehicle, o.riderPhone]
                            .whereType<String>()
                            .join(' · ')),
                      ),
                    ),
                  Card(
                    child: Padding(
                      padding: const EdgeInsets.all(14),
                      child: Column(children: [
                        for (final s in OrderStatus.journey)
                          _Step(
                              label: s.label,
                              done: !o.status.isClosed
                                  ? s.index < o.status.index
                                  : o.status == OrderStatus.delivered,
                              now: s == o.status),
                        if (o.status == OrderStatus.cancelled ||
                            o.status == OrderStatus.rejected)
                          _Step(label: o.status.label, done: false, now: true),
                      ]),
                    ),
                  ),
                  Card(
                    child: Padding(
                      padding: const EdgeInsets.all(14),
                      child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(o.storeName,
                                style: const TextStyle(
                                    fontWeight: FontWeight.w800)),
                            Text(o.address,
                                style: const TextStyle(color: Colors.black54)),
                            const Divider(),
                            for (final i in o.items)
                              Row(children: [
                                Expanded(
                                    child: Text('${i.name} × ${i.quantity}')),
                                Text(rupees(i.lineTotal))
                              ]),
                            Row(children: [
                              const Expanded(child: Text('Delivery')),
                              Text(rupees(o.deliveryFee))
                            ]),
                            const Divider(),
                            Row(children: [
                              Expanded(
                                  child: Text(
                                      'Kul (${o.paymentMethod == 'COD' ? 'ghar par cash' : o.paymentMethod})',
                                      style: const TextStyle(
                                          fontWeight: FontWeight.w800))),
                              Text(rupees(o.total),
                                  style: const TextStyle(
                                      fontWeight: FontWeight.w800)),
                            ]),
                          ]),
                    ),
                  ),
                  const SizedBox(height: 8),
                  Wrap(spacing: 10, runSpacing: 10, children: [
                    PhotoChatButton(
                        topic: 'order', id: o.id, label: 'Dukaan ko tasveer / baat'),
                    PrintBillButton(kind: 'order', id: o.id),
                  ]),
                  if ((o.status == OrderStatus.placed &&
                          o.pendingChange == null) ||
                      o.status == OrderStatus.pendingPayment) ...[
                    const SizedBox(height: 8),
                    OutlinedButton(
                        onPressed: _cancel,
                        child: const Text('Order cancel karein')),
                  ],
                  if (o.status == OrderStatus.delivered) ...[
                    const SizedBox(height: 8),
                    FilledButton(
                        onPressed: () => context.go('/'),
                        child: const Text('Shukriya! Home par wapas')),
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
          Icon(
              done
                  ? Icons.check_circle
                  : (now
                      ? Icons.radio_button_checked
                      : Icons.radio_button_unchecked),
              color:
                  done ? SkColors.ok : (now ? SkColors.brand : Colors.black26)),
          const SizedBox(width: 10),
          Expanded(
              child: Text(label,
                  style: TextStyle(
                      color: done || now ? Colors.black87 : Colors.black38,
                      fontWeight: now ? FontWeight.w700 : null))),
        ]),
      );
}

/// "Bill mein tabdeeli": what changed (with the pharmacy's note per line), new total, approve / decline.
class _ChangeCard extends StatelessWidget {
  const _ChangeCard(
      {required this.change,
      required this.deliveryFee,
      required this.onDecide});
  final BillChange change;
  final double deliveryFee;
  final void Function(bool approve) onDecide;

  @override
  Widget build(BuildContext context) {
    final newNames = change.newItems.map((l) => l.name).toSet();
    final removed =
        change.oldItems.where((l) => !newNames.contains(l.name)).toList();
    return Padding(
      padding: const EdgeInsets.only(bottom: 10),
      child: AttentionPulse(
        radius: 16,
        child: Card(
          margin: EdgeInsets.zero,
          child: Padding(
            padding: const EdgeInsets.all(14),
            child:
                Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              const Row(children: [
                Icon(Icons.edit_note, color: SkColors.brand),
                SizedBox(width: 8),
                Expanded(
                    child: Text('Bill mein tabdeeli: aap ki manzoori chahiye',
                        style: TextStyle(
                            fontWeight: FontWeight.w900, fontSize: 16))),
              ]),
              const SizedBox(height: 6),
              const Text(
                  'Pharmacy ne aap ke bill mein yeh tabdeeli ki hai. Theek hai to "Manzoor" dabayein.',
                  style: TextStyle(color: Colors.black54)),
              if (change.note != null && change.note!.isNotEmpty)
                Padding(
                    padding: const EdgeInsets.only(top: 6),
                    child: Text(change.note!,
                        style: const TextStyle(fontStyle: FontStyle.italic))),
              const Divider(),
              for (final l in removed)
                Padding(
                  padding: const EdgeInsets.symmetric(vertical: 2),
                  child: Text('${l.name} × ${l.quantity}  (hata di gayi)',
                      style: const TextStyle(
                          color: Colors.black45,
                          decoration: TextDecoration.lineThrough)),
                ),
              for (final l in change.newItems)
                Padding(
                  padding: const EdgeInsets.symmetric(vertical: 3),
                  child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Row(children: [
                          Expanded(child: Text('${l.name} × ${l.quantity}')),
                          Text(rupees(l.total))
                        ]),
                        if (l.note != null)
                          Text(l.note!,
                              style: const TextStyle(
                                  color: SkColors.brand,
                                  fontSize: 13,
                                  fontWeight: FontWeight.w600)),
                      ]),
                ),
              Row(children: [
                const Expanded(child: Text('Delivery')),
                Text(rupees(deliveryFee))
              ]),
              const Divider(),
              Row(children: [
                const Expanded(
                    child: Text('Naya kul',
                        style: TextStyle(fontWeight: FontWeight.w900))),
                if (change.oldTotal != change.newTotal)
                  Padding(
                    padding: const EdgeInsets.only(right: 8),
                    child: Text(rupees(change.oldTotal),
                        style: const TextStyle(
                            color: Colors.black38,
                            decoration: TextDecoration.lineThrough)),
                  ),
                Text(rupees(change.newTotal),
                    style: const TextStyle(
                        fontWeight: FontWeight.w900,
                        fontSize: 18,
                        color: SkColors.brand)),
              ]),
              const SizedBox(height: 10),
              Row(children: [
                Expanded(
                    child: OutlinedButton(
                        onPressed: () => onDecide(false),
                        child: const Text('Cancel'))),
                const SizedBox(width: 10),
                Expanded(
                    flex: 2,
                    child: FilledButton(
                        onPressed: () => onDecide(true),
                        child: const Text('Manzoor'))),
              ]),
            ]),
          ),
        ),
      ),
    );
  }
}
