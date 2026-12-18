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
        title: Text(tx('Cancel this order?', 'یہ آرڈر کینسل کریں؟')),
        content: Text(tx('The part from shops that have not started yet will be cancelled.', 'جن دکانوں نے ابھی کام شروع نہیں کیا، ان کا حصہ کینسل ہو جائے گا۔')),
        actions: [
          TextButton(onPressed: () => Navigator.pop(c, false), child: Text(tx('Back', 'واپس'))),
          FilledButton(onPressed: () => Navigator.pop(c, true), child: Text(tx('Yes, cancel', 'ہاں، کینسل کریں'))),
        ],
      ),
    );
    if (ok != true) return;
    try {
      final msg = await ref.read(marketRepositoryProvider).cancelGroup(id);
      ref.invalidate(_groupProvider(id));
      if (context.mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(msg ?? tx('Order cancelled.', 'آرڈر کینسل ہو گیا۔'))));
    } catch (e) {
      if (context.mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(friendlyError(e))));
    }
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final g = ref.watch(_groupProvider(id));
    return Scaffold(
      appBar: AppBar(title: Text(tx('My order', 'میرا آرڈر'))),
      body: g.when(
        loading: () => const Center(child: CircularProgressIndicator()),
        error: (e, _) => ErrorNote(e, onRetry: () => ref.invalidate(_groupProvider(id))),
        data: (o) => RefreshIndicator(
          onRefresh: () async => ref.invalidate(_groupProvider(id)),
          child: ListView(padding: const EdgeInsets.fromLTRB(16, 4, 16, 24), children: [
            if (justPlaced)
              Card(
                color: SkColors.okBg,
                child: Padding(
                  padding: EdgeInsets.all(14),
                  child: Text(tx('Order sent. Each shop will prepare its part.', 'آرڈر چلا گیا۔ ہر دکان اپنا حصہ تیار کرے گی۔'),
                      style: TextStyle(color: SkColors.ok, fontWeight: FontWeight.w700)),
                ),
              ),
            Card(
              child: Padding(
                padding: const EdgeInsets.all(14),
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text(tx('Order ${o.number}', 'آرڈر ${o.number}'), style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w900)),
                  Text(tx('${o.bills.length} shops · ${statusWords(o.status)}', '${o.bills.length} دکانیں · ${statusWords(o.status)}'), style: const TextStyle(color: Colors.black54)),
                  const SizedBox(height: 8),
                  Text(o.address, style: const TextStyle(color: Colors.black54, fontSize: 12.5)),
                  const Divider(),
                  _row(tx('Items', 'سامان'), rs(o.subtotal)),
                  if (o.discount > 0) _row(tx('Pharmacy discount', 'فارمیسی ڈسکاؤنٹ'), '- ${rs(o.discount)}'),
                  _row(tx('Delivery', 'ڈیلیوری'), rs(o.deliveryFee)),
                  if (o.deliverySaving > 0) _row(tx('Delivery saving', 'ڈیلیوری میں بچت'), rs(o.deliverySaving)),
                  _row(tx('Cash to pay the rider', 'رائیڈر کو کیش دینا ہے'), rs(o.amountDue), bold: true),
                  const SizedBox(height: 8),
                  PrintBillButton(kind: 'group', id: id, label: tx('Print full bill / PDF', 'پورا بل پرنٹ / PDF')),
                ]),
              ),
            ),
            Padding(
              padding: EdgeInsets.fromLTRB(4, 10, 4, 4),
              child: Text(tx('Separate bill for each shop', 'ہر دکان کا الگ بل'), style: TextStyle(fontWeight: FontWeight.w800)),
            ),
            for (final b in o.bills) _bill(context, b),
            if (o.bills.any((b) => b.status == 'placed' || b.status == 'pending_payment'))
              TextButton(onPressed: () => _cancel(context, ref), child: Text(tx('Cancel order', 'آرڈر کینسل کریں'))),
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
                Text(tx('Bill ${b.orderNumber} · ${statusWords(b.status)}', 'بل ${b.orderNumber} · ${statusWords(b.status)}'), style: const TextStyle(color: Colors.black54, fontSize: 12.5)),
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
          if (b.discount > 0) _row(tx('Pharmacy discount', 'فارمیسی ڈسکاؤنٹ'), '- ${rs(b.discount)}'),
          _row(tx('Delivery', 'ڈیلیوری'), rs(b.deliveryFee)),
          _row(tx("This shop's bill", 'اس دکان کا بل'), rs(b.total), bold: true),
          if (b.deliveryCode != null)
            Text(tx('Give this code to the rider: ${b.deliveryCode}', 'رائیڈر کو یہ کوڈ بتائیں: ${b.deliveryCode}'), style: const TextStyle(color: SkColors.ok, fontWeight: FontWeight.w700)),
          Align(
            alignment: Alignment.centerRight,
            child: Wrap(spacing: 4, children: [
              PhotoChatButton(topic: 'order', id: b.orderId, label: tx('Photo / chat', 'تصویر / بات')),
              TextButton(onPressed: () => context.push('/order/${b.orderId}'), child: Text(tx('View details', 'تفصیل دیکھیں'))),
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
