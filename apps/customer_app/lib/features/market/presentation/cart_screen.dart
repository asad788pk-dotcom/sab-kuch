import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_core/flutter_core.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../app/providers.dart';
import '../../addresses/domain/picked_address.dart';
import '../data/basket.dart';
import '../data/market.dart';
import '../data/market_providers.dart';
import 'widgets.dart';

/// "Meri cart": saman from several shops (and a pharmacist's medicine bill) in one cart, one payment.
/// After the order each shop gets its own bill and its own share of the money.
class CartScreen extends ConsumerStatefulWidget {
  const CartScreen({super.key});
  @override
  ConsumerState<CartScreen> createState() => _CartScreenState();
}

class _CartScreenState extends ConsumerState<CartScreen> {
  final _note = TextEditingController();
  final _busy = <String>{};
  bool _placing = false;

  @override
  void dispose() {
    _note.dispose();
    super.dispose();
  }

  Future<void> _run(String key, Future<void> Function() f) async {
    setState(() => _busy.add(key));
    try {
      await f();
      ref.invalidate(basketProvider);
    } catch (e) {
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(friendlyError(e))));
    } finally {
      if (mounted) setState(() => _busy.remove(key));
    }
  }

  void _setQty(BasketPart p, BasketItem i, int q) =>
      _run('${p.key}:${i.variantId}', () => ref.read(marketRepositoryProvider).setQty(p.storeId, i.variantId!, q));

  Future<void> _removePart(BasketPart p) => _run(p.key, () async {
        final repo = ref.read(marketRepositoryProvider);
        if (p.isMedicineBill) {
          await repo.dropBill(p.quotationId!);
        } else {
          for (final i in p.items) {
            if (i.variantId != null) await repo.setQty(p.storeId, i.variantId!, 0);
          }
        }
      });

  Future<void> _pickAddress() async {
    final p = await context.push<PickedAddress>('/address', extra: ref.read(deliveryAddressProvider));
    if (p != null) ref.read(deliveryAddressProvider.notifier).state = p;
  }

  Future<void> _place(Basket b) async {
    final a = ref.read(deliveryAddressProvider);
    if (a == null) return _pickAddress();
    setState(() => _placing = true);
    final started = DateTime.now();
    try {
      final g = await ref.read(marketRepositoryProvider).checkoutAll(
            parts: [for (final p in b.parts) if (p.problem == null) p.key],
            address: a.text,
            lat: a.point.latitude,
            lng: a.point.longitude,
            note: _note.text.trim(),
          );
      ref.invalidate(basketProvider);
      if (!mounted) return;
      // One shop: its own order page as before. Several: the page with every shop's bill.
      context.pushReplacement(g.orderIds.length == 1 ? '/order/${g.orderIds.first}?new=1' : '/group/${g.groupId}?new=1');
    } catch (e) {
      ref.invalidate(basketProvider);
      // A slow connection can drop the answer after the server already placed the order.
      // Look before saying it failed, so the customer does not order twice.
      if (e is DioException && e.response == null) {
        final id = await ref.read(marketRepositoryProvider).groupPlacedSince(started).catchError((_) => null);
        if (id != null && mounted) {
          context.pushReplacement('/group/$id?new=1');
          return;
        }
      }
      if (mounted) {
        setState(() => _placing = false);
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(friendlyError(e))));
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final basket = ref.watch(basketProvider);
    final a = ref.watch(deliveryAddressProvider);
    return Scaffold(
      appBar: AppBar(title: Text(tx('My cart', 'میری کارٹ'))),
      body: basket.when(
        loading: () => const Center(child: CircularProgressIndicator()),
        error: (e, _) => ErrorNote(e, onRetry: () => ref.invalidate(basketProvider)),
        data: (b) {
          if (b.isEmpty) {
            return EmptyNote(tx('Your cart is empty. Add items from any shop, or put a pharmacy bill "In cart".', 'کارٹ خالی ہے۔ کسی بھی دکان سے سامان ڈالیں، یا فارمیسی کا بل "کارٹ میں رکھیں"۔'),
                icon: Icons.shopping_cart_outlined);
          }
          final ok = b.parts.where((p) => p.problem == null).length;
          return RefreshIndicator(
            onRefresh: () async => ref.invalidate(basketProvider),
            child: ListView(padding: const EdgeInsets.fromLTRB(16, 4, 16, 24), children: [
              if (b.parts.length > 1)
                Padding(
                  padding: const EdgeInsets.only(bottom: 8),
                  child: Text(tx('Items from ${b.parts.length} shops, one payment. You get a separate bill from each shop.', '${b.parts.length} دکانوں کا سامان، ایک ادائیگی۔ ہر دکان کا بل الگ ملے گا۔'),
                      style: const TextStyle(color: Colors.black54)),
                ),
              for (final p in b.parts) _part(p),
              Card(
                child: Padding(
                  padding: const EdgeInsets.all(14),
                  child: Column(children: [
                    _row(tx('Items', 'سامان'), rs(b.subtotal)),
                    if (b.discount > 0) _row(tx('Pharmacy discount', 'فارمیسی ڈسکاؤنٹ'), '- ${rs(b.discount)}'),
                    _row(tx('Delivery', 'ڈیلیوری'), b.deliveryFee == null ? tx('After choosing the address', 'پتہ چننے پر') : rs(b.deliveryFee!)),
                    if (b.deliverySaving > 0)
                      Align(
                        alignment: Alignment.centerLeft,
                        child: Text(tx('You save ${rs(b.deliverySaving)} on delivery by ordering together', 'ایک ساتھ منگوانے پر ڈیلیوری میں ${rs(b.deliverySaving)} کی بچت'),
                            style: const TextStyle(color: SkColors.ok, fontWeight: FontWeight.w600)),
                      ),
                    const Divider(),
                    _row(tx('Total (one payment)', 'کل (ایک ادائیگی)'), b.total == null ? '—' : rs(b.total!), bold: true),
                  ]),
                ),
              ),
              ListTile(
                contentPadding: EdgeInsets.zero,
                leading: const Icon(Icons.place_outlined),
                title: Text(a?.text ?? tx('Choose address', 'پتہ چنیں'), maxLines: 2, overflow: TextOverflow.ellipsis),
                trailing: TextButton(onPressed: _pickAddress, child: Text(a == null ? tx('Choose', 'چنیں') : tx('Change', 'بدلیں'))),
              ),
              TextField(
                  controller: _note, maxLength: 200, decoration: InputDecoration(labelText: tx('Note (optional)', 'نوٹ (اختیاری)'), isDense: true)),
              Row(children: [Icon(Icons.payments_outlined, size: 18), SizedBox(width: 6), Text(tx('Payment: cash on delivery', 'ادائیگی: کیش آن ڈیلیوری'))]),
              if (ok > b.maxShops)
                Padding(
                  padding: const EdgeInsets.only(top: 8),
                  child: Text(tx('At most ${b.maxShops} shops in one order. Remove some shops.', 'ایک آرڈر میں زیادہ سے زیادہ ${b.maxShops} دکانیں۔ کچھ دکانیں ہٹا دیں۔'),
                      style: TextStyle(color: Theme.of(context).colorScheme.error)),
                ),
              const SizedBox(height: 14),
              FilledButton(
                style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(54)),
                onPressed: _placing || !b.canOrder ? null : () => _place(b),
                child: _placing
                    ? const SizedBox(width: 22, height: 22, child: CircularProgressIndicator(strokeWidth: 2.5, color: Colors.white))
                    : Text(a == null ? tx('Choose address', 'پتہ چنیں') : tx("Place order${b.total == null ? '' : ' · ${rs(b.total!)}'}", "آرڈر بھیجیں${b.total == null ? '' : ' · ${rs(b.total!)}'}")),
              ),
            ]),
          );
        },
      ),
    );
  }

  Widget _part(BasketPart p) {
    final c = hexColor(p.color);
    final busyPart = _busy.contains(p.key);
    return Card(
      child: Padding(
        padding: const EdgeInsets.fromLTRB(14, 10, 8, 12),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Row(children: [
            Icon(p.isMedicineBill ? Icons.local_pharmacy_outlined : Icons.storefront_outlined, color: c),
            const SizedBox(width: 8),
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text(p.storeName, style: const TextStyle(fontWeight: FontWeight.w800)),
                Text(p.isMedicineBill ? tx('Pharmacist-verified bill', 'فارماسسٹ کا تصدیق شدہ بل') : p.typeName, style: const TextStyle(color: Colors.black54, fontSize: 12.5)),
              ]),
            ),
            TextButton(onPressed: busyPart ? null : () => _removePart(p), child: Text(tx('Remove', 'ہٹائیں'))),
          ]),
          for (final i in p.items)
            Row(children: [
              Expanded(
                child: Text('${i.name}${i.label.isEmpty ? '' : ' (${i.label})'}',
                    style: TextStyle(color: i.inStock ? null : Colors.black38, decoration: i.inStock ? null : TextDecoration.lineThrough)),
              ),
              if (p.isMedicineBill)
                Padding(padding: const EdgeInsets.symmetric(horizontal: 8), child: Text('× ${i.quantity}'))
              else
                _Qty(
                  qty: i.quantity,
                  color: c,
                  busy: _busy.contains('${p.key}:${i.variantId}') || busyPart,
                  onChange: (q) => _setQty(p, i, q),
                ),
              SizedBox(width: 78, child: Text(rs(i.lineTotal), textAlign: TextAlign.end)),
            ]),
          const Divider(height: 14),
          if (p.discount > 0)
            Text(tx('Pharmacy discount: - ${rs(p.discount)}', 'فارمیسی ڈسکاؤنٹ: - ${rs(p.discount)}'),
                style: const TextStyle(color: SkColors.ok, fontSize: 12.5, fontWeight: FontWeight.w600)),
          Row(children: [
            Expanded(
              child: Text(
                p.deliveryFee == null
                    ? tx('Delivery: after choosing the address', 'ڈیلیوری: پتہ چننے پر')
                    : p.ownRider
                        ? tx("Delivery (shop's own rider): ${rs(p.deliveryFee!)}", 'ڈیلیوری (دکان کا اپنا رائیڈر): ${rs(p.deliveryFee!)}')
                        : p.deliveryFeeNormal != null && p.deliveryFee! < p.deliveryFeeNormal!
                            ? tx('Delivery: ${rs(p.deliveryFee!)} (alone ${rs(p.deliveryFeeNormal!)})', 'ڈیلیوری: ${rs(p.deliveryFee!)} (اکیلے ${rs(p.deliveryFeeNormal!)})')
                            : tx('Delivery: ${rs(p.deliveryFee!)}', 'ڈیلیوری: ${rs(p.deliveryFee!)}'),
                style: const TextStyle(color: Colors.black54, fontSize: 12.5),
              ),
            ),
            Text(tx("This shop's bill ${rs(p.total ?? p.subtotal)}", 'اس دکان کا بل ${rs(p.total ?? p.subtotal)}'), style: const TextStyle(fontWeight: FontWeight.w700)),
          ]),
          if (p.problem != null)
            Padding(
              padding: const EdgeInsets.only(top: 6),
              child: Text(tx('${p.problem} This shop will not be part of this order.', '${p.problem} یہ دکان اس آرڈر میں شامل نہیں ہوگی۔'),
                  style: TextStyle(color: Theme.of(context).colorScheme.error, fontWeight: FontWeight.w600)),
            ),
        ]),
      ),
    );
  }

  Widget _row(String a, String b, {bool bold = false}) => Padding(
        padding: const EdgeInsets.symmetric(vertical: 3),
        child: Row(children: [
          Expanded(child: Text(a, style: TextStyle(fontWeight: bold ? FontWeight.w800 : null))),
          Text(b, style: TextStyle(fontWeight: bold ? FontWeight.w800 : FontWeight.w600)),
        ]),
      );
}

class _Qty extends StatelessWidget {
  const _Qty({required this.qty, required this.color, required this.busy, required this.onChange});
  final int qty;
  final Color color;
  final bool busy;
  final ValueChanged<int> onChange;
  @override
  Widget build(BuildContext context) => Row(mainAxisSize: MainAxisSize.min, children: [
        IconButton(
          tooltip: qty == 1 ? tx('Remove', 'ہٹا دیں') : tx('Decrease', 'کم کریں'),
          visualDensity: VisualDensity.compact,
          onPressed: busy ? null : () => onChange(qty - 1),
          icon: Icon(qty == 1 ? Icons.delete_outline : Icons.remove_circle_outline, size: 20),
          color: color,
        ),
        SizedBox(width: 20, child: Text('$qty', textAlign: TextAlign.center, style: const TextStyle(fontWeight: FontWeight.w800))),
        IconButton(
          tooltip: tx('Increase', 'بڑھائیں'),
          visualDensity: VisualDensity.compact,
          onPressed: busy || qty >= 99 ? null : () => onChange(qty + 1),
          icon: const Icon(Icons.add_circle, size: 20),
          color: color,
        ),
      ]);
}
