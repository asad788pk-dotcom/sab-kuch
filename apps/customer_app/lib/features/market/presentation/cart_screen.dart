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
      appBar: AppBar(title: const Text('Meri cart')),
      body: basket.when(
        loading: () => const Center(child: CircularProgressIndicator()),
        error: (e, _) => ErrorNote(e, onRetry: () => ref.invalidate(basketProvider)),
        data: (b) {
          if (b.isEmpty) {
            return const EmptyNote('Cart khaali hai. Kisi bhi dukaan se saman daalein, ya pharmacy ka bill "Cart mein rakhein".',
                icon: Icons.shopping_cart_outlined);
          }
          final ok = b.parts.where((p) => p.problem == null).length;
          return RefreshIndicator(
            onRefresh: () async => ref.invalidate(basketProvider),
            child: ListView(padding: const EdgeInsets.fromLTRB(16, 4, 16, 24), children: [
              if (b.parts.length > 1)
                Padding(
                  padding: const EdgeInsets.only(bottom: 8),
                  child: Text('${b.parts.length} dukanon ka saman, aik payment. Har dukaan ka bill alag milega.',
                      style: const TextStyle(color: Colors.black54)),
                ),
              for (final p in b.parts) _part(p),
              Card(
                child: Padding(
                  padding: const EdgeInsets.all(14),
                  child: Column(children: [
                    _row('Saman', rs(b.subtotal)),
                    _row('Delivery', b.deliveryFee == null ? 'Pata chunne par' : rs(b.deliveryFee!)),
                    if (b.deliverySaving > 0)
                      Align(
                        alignment: Alignment.centerLeft,
                        child: Text('Aik saath mangwane par delivery mein ${rs(b.deliverySaving)} ki bachat',
                            style: const TextStyle(color: SkColors.ok, fontWeight: FontWeight.w600)),
                      ),
                    const Divider(),
                    _row('Kul (aik payment)', b.total == null ? '—' : rs(b.total!), bold: true),
                  ]),
                ),
              ),
              ListTile(
                contentPadding: EdgeInsets.zero,
                leading: const Icon(Icons.place_outlined),
                title: Text(a?.text ?? 'Pata chunein', maxLines: 2, overflow: TextOverflow.ellipsis),
                trailing: TextButton(onPressed: _pickAddress, child: Text(a == null ? 'Chunein' : 'Badlein')),
              ),
              TextField(
                  controller: _note, maxLength: 200, decoration: const InputDecoration(labelText: 'Note (ikhtiyari)', isDense: true)),
              const Row(children: [Icon(Icons.payments_outlined, size: 18), SizedBox(width: 6), Text('Payment: cash on delivery')]),
              if (ok > b.maxShops)
                Padding(
                  padding: const EdgeInsets.only(top: 8),
                  child: Text('Aik order mein zyada se zyada ${b.maxShops} dukanein. Kuch dukanein hata dein.',
                      style: TextStyle(color: Theme.of(context).colorScheme.error)),
                ),
              const SizedBox(height: 14),
              FilledButton(
                style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(54)),
                onPressed: _placing || !b.canOrder ? null : () => _place(b),
                child: _placing
                    ? const SizedBox(width: 22, height: 22, child: CircularProgressIndicator(strokeWidth: 2.5, color: Colors.white))
                    : Text(a == null ? 'Pata chunein' : 'Order bhejein${b.total == null ? '' : ' · ${rs(b.total!)}'}'),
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
                Text(p.isMedicineBill ? 'Pharmacist ka tasdeeq shuda bill' : p.typeName, style: const TextStyle(color: Colors.black54, fontSize: 12.5)),
              ]),
            ),
            TextButton(onPressed: busyPart ? null : () => _removePart(p), child: const Text('Hatayein')),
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
          Row(children: [
            Expanded(
              child: Text(
                p.deliveryFee == null
                    ? 'Delivery: pata chunne par'
                    : p.ownRider
                        ? 'Delivery (dukaan ka apna rider): ${rs(p.deliveryFee!)}'
                        : p.deliveryFeeNormal != null && p.deliveryFee! < p.deliveryFeeNormal!
                            ? 'Delivery: ${rs(p.deliveryFee!)} (akele ${rs(p.deliveryFeeNormal!)})'
                            : 'Delivery: ${rs(p.deliveryFee!)}',
                style: const TextStyle(color: Colors.black54, fontSize: 12.5),
              ),
            ),
            Text('Is dukaan ka bill ${rs(p.total ?? p.subtotal)}', style: const TextStyle(fontWeight: FontWeight.w700)),
          ]),
          if (p.problem != null)
            Padding(
              padding: const EdgeInsets.only(top: 6),
              child: Text('${p.problem} Yeh dukaan is order mein shamil nahi hogi.',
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
          tooltip: qty == 1 ? 'Hata dein' : 'Kam karein',
          visualDensity: VisualDensity.compact,
          onPressed: busy ? null : () => onChange(qty - 1),
          icon: Icon(qty == 1 ? Icons.delete_outline : Icons.remove_circle_outline, size: 20),
          color: color,
        ),
        SizedBox(width: 20, child: Text('$qty', textAlign: TextAlign.center, style: const TextStyle(fontWeight: FontWeight.w800))),
        IconButton(
          tooltip: 'Barhaein',
          visualDensity: VisualDensity.compact,
          onPressed: busy || qty >= 99 ? null : () => onChange(qty + 1),
          icon: const Icon(Icons.add_circle, size: 20),
          color: color,
        ),
      ]);
}
