import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_core/flutter_core.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../photos/photo_chat.dart';
import '../data/basket.dart';
import '../data/market.dart';
import '../data/market_providers.dart';
import 'widgets.dart';

const _closed = {'delivered', 'cancelled', 'rejected', 'returned'};

/// The group page re-reads itself every 10 seconds while any shop's order is still moving,
/// so bills, rider and delivery codes appear without the customer pulling down.
final _groupProvider = FutureProvider.autoDispose.family<OrderGroup, String>((ref, id) async {
  final g = await ref.watch(marketRepositoryProvider).orderGroup(id);
  if (g.bills.any((b) => !_closed.contains(b.status))) {
    final t = Timer(const Duration(seconds: 10), ref.invalidateSelf);
    ref.onDispose(t.cancel);
  }
  return g;
});

/// One order with several shops: one number and one total, and every shop's own bill under it.
class GroupOrderScreen extends ConsumerWidget {
  const GroupOrderScreen({super.key, required this.id, this.justPlaced = false});
  final String id;
  final bool justPlaced;

  Future<void> _cancel(BuildContext context, WidgetRef ref) async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (c) => AlertDialog(
        title: const Text('Yeh order cancel karein?'),
        content: const Text('Jin dukanon ne abhi kaam shuru nahi kiya, un ka hissa cancel ho jayega.'),
        actions: [
          TextButton(onPressed: () => Navigator.pop(c, false), child: const Text('Wapas')),
          FilledButton(onPressed: () => Navigator.pop(c, true), child: const Text('Haan, cancel karein')),
        ],
      ),
    );
    if (ok != true) return;
    try {
      final msg = await ref.read(marketRepositoryProvider).cancelGroup(id);
      ref.invalidate(_groupProvider(id));
      if (context.mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(msg ?? 'Order cancel ho gaya.')));
    } catch (e) {
      if (context.mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(friendlyError(e))));
    }
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final g = ref.watch(_groupProvider(id));
    return Scaffold(
      appBar: AppBar(title: const Text('Mera order')),
      body: g.when(
        loading: () => const Center(child: CircularProgressIndicator()),
        error: (e, _) => ErrorNote(e, onRetry: () => ref.invalidate(_groupProvider(id))),
        data: (o) => RefreshIndicator(
          onRefresh: () async => ref.invalidate(_groupProvider(id)),
          child: ListView(padding: const EdgeInsets.fromLTRB(16, 4, 16, 24), children: [
            if (justPlaced)
              const Card(
                color: SkColors.okBg,
                child: Padding(
                  padding: EdgeInsets.all(14),
                  child: Text('Order chala gaya. Har dukaan apna hissa tayyar karegi.',
                      style: TextStyle(color: SkColors.ok, fontWeight: FontWeight.w700)),
                ),
              ),
            Card(
              child: Padding(
                padding: const EdgeInsets.all(14),
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text('Order ${o.number}', style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w900)),
                  Text('${o.bills.length} dukanein · ${statusWords(o.status)}', style: const TextStyle(color: Colors.black54)),
                  const SizedBox(height: 8),
                  Text(o.address, style: const TextStyle(color: Colors.black54, fontSize: 12.5)),
                  const Divider(),
                  _row('Saman', rs(o.subtotal)),
                  _row('Delivery', rs(o.deliveryFee)),
                  if (o.deliverySaving > 0) _row('Delivery mein bachat', rs(o.deliverySaving)),
                  _row('Rider ko cash dena hai', rs(o.amountDue), bold: true),
                  const SizedBox(height: 8),
                  PrintBillButton(kind: 'group', id: id, label: 'Poora bill print / PDF'),
                ]),
              ),
            ),
            const Padding(
              padding: EdgeInsets.fromLTRB(4, 10, 4, 4),
              child: Text('Har dukaan ka alag bill', style: TextStyle(fontWeight: FontWeight.w800)),
            ),
            for (final b in o.bills) _bill(context, b),
            if (o.bills.any((b) => b.status == 'placed' || b.status == 'pending_payment'))
              TextButton(onPressed: () => _cancel(context, ref), child: const Text('Order cancel karein')),
          ]),
        ),
      ),
    );
  }

  Widget _bill(BuildContext context, GroupBill b) {
    final c = hexColor(b.color);
    return Card(
      child: Padding(
        padding: const EdgeInsets.fromLTRB(14, 10, 14, 12),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Row(children: [
            Icon(Icons.receipt_long_outlined, color: c),
            const SizedBox(width: 8),
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text(b.storeName, style: const TextStyle(fontWeight: FontWeight.w800)),
                Text('Bill ${b.orderNumber} · ${statusWords(b.status)}', style: const TextStyle(color: Colors.black54, fontSize: 12.5)),
              ]),
            ),
          ]),
          const SizedBox(height: 6),
          for (final i in b.items)
            Row(children: [
              Expanded(child: Text('${i.name}${i.label.isEmpty ? '' : ' (${i.label})'} × ${i.quantity}')),
              Text(rs(i.lineTotal)),
            ]),
          const Divider(height: 14),
          _row('Delivery', rs(b.deliveryFee)),
          _row('Is dukaan ka bill', rs(b.total), bold: true),
          if (b.deliveryCode != null)
            Text('Rider ko yeh code batayein: ${b.deliveryCode}', style: const TextStyle(color: SkColors.ok, fontWeight: FontWeight.w700)),
          Align(
            alignment: Alignment.centerRight,
            child: Wrap(spacing: 4, children: [
              PhotoChatButton(topic: 'order', id: b.orderId, label: 'Tasveer / baat'),
              TextButton(onPressed: () => context.push('/order/${b.orderId}'), child: const Text('Tafseel dekhein')),
            ]),
          ),
        ]),
      ),
    );
  }

  Widget _row(String a, String b, {bool bold = false}) => Padding(
        padding: const EdgeInsets.symmetric(vertical: 2),
        child: Row(children: [
          Expanded(child: Text(a, style: TextStyle(fontWeight: bold ? FontWeight.w800 : null))),
          Text(b, style: TextStyle(fontWeight: bold ? FontWeight.w800 : FontWeight.w600)),
        ]),
      );
}
