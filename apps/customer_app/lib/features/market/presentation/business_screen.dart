import 'package:flutter/material.dart';
import 'package:flutter_core/flutter_core.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../app/providers.dart';
import '../../../app/responsive.dart';
import '../../addresses/domain/picked_address.dart';
import '../data/market.dart';
import '../data/market_providers.dart';
import 'widgets.dart';

/// One shop (its catalog and cart, cash on delivery) or one service provider (book a visit).
class BusinessScreen extends ConsumerStatefulWidget {
  const BusinessScreen({super.key, required this.id, this.query});
  final String id;
  final String? query;
  @override
  ConsumerState<BusinessScreen> createState() => _BusinessScreenState();
}

class _BusinessScreenState extends ConsumerState<BusinessScreen> {
  Business? _b;
  List<Product> _products = const [];
  Cart _cart = const Cart();
  Object? _error;
  bool _loading = true;
  final _busy = <String>{};
  late final _filter = TextEditingController(text: widget.query ?? '');

  /// The qisam chip picked inside this shop (null = everything).
  int? _cat;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _filter.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    final repo = ref.read(marketRepositoryProvider);
    setState(() => (_loading = true, _error = null));
    try {
      final b = await repo.business(widget.id);
      var products = const <Product>[];
      var cart = const Cart();
      if (b.kind == BizKind.shop) {
        products = await repo.products(widget.id);
        cart = await repo.cart(widget.id);
      }
      if (mounted) setState(() => (_b = b, _products = products, _cart = cart));
    } catch (e) {
      if (mounted) setState(() => _error = e);
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _set(Variant v, int qty) async {
    if (_busy.contains(v.id)) return;
    setState(() => _busy.add(v.id));
    final repo = ref.read(marketRepositoryProvider);
    try {
      await repo.setQty(widget.id, v.id, qty);
      final c = await repo.cart(widget.id);
      if (mounted) setState(() => _cart = c);
    } catch (e) {
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(friendlyError(e))));
    } finally {
      if (mounted) setState(() => _busy.remove(v.id));
    }
  }

  @override
  Widget build(BuildContext context) {
    final b = _b;
    if (b == null) {
      return Scaffold(
        appBar: AppBar(),
        body: _loading ? const Center(child: CircularProgressIndicator()) : ErrorNote(_error ?? 'Nahi mila', onRetry: _load),
      );
    }
    if (b.kind == BizKind.service) return _service(b);
    if (b.kind == BizKind.rx) return _pharmacy(b);
    return _shop(b);
  }

  Widget _top(Business b) {
    final c = hexColor(b.color);
    return Container(
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(color: c.withValues(alpha: .08), borderRadius: BorderRadius.circular(16)),
      child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
        TintIcon(icon: bizIcon(b.icon), color: c, size: 52),
        const SizedBox(width: 14),
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(b.name, style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w900)),
            if (b.typeName != null) Text(b.typeName!, style: TextStyle(color: c, fontWeight: FontWeight.w700)),
            if (b.address != null) Text(b.address!, style: const TextStyle(color: Colors.black54, fontSize: 13)),
            if (b.description != null && b.description!.isNotEmpty) ...[const SizedBox(height: 6), Text(b.description!)],
            if (!b.isOpen) const Text('Abhi band hai', style: TextStyle(color: SkColors.warn, fontWeight: FontWeight.w700)),
          ]),
        ),
      ]),
    );
  }

  Widget _pharmacy(Business b) => Scaffold(
        appBar: AppBar(title: Text(b.name)),
        body: ListView(padding: pageInsets(context.screenWidth, maxWidth: Breaks.form, top: 16, bottom: 16), children: [
          _top(b),
          const SizedBox(height: 16),
          const Text('Dawai nuskhay ke zariye milti hai. Pharmacist har dawai khud check karta hai.'),
          const SizedBox(height: 12),
          FilledButton.icon(
            onPressed: () => context.push('/rx/new?kind=prescription'),
            icon: const Icon(Icons.photo_camera_outlined),
            label: const Text('Nuskha bhejein'),
          ),
        ]),
      );

  Widget _service(Business b) {
    final c = hexColor(b.color);
    return Scaffold(
      appBar: AppBar(title: Text(b.name)),
      body: ListView(padding: pageInsets(context.screenWidth, maxWidth: Breaks.form, top: 16, bottom: 16), children: [
        _top(b),
        const SizedBox(height: 14),
        if (b.categoryNames.isNotEmpty) ...[
          const Text('Yeh kaam karte hain', style: TextStyle(fontWeight: FontWeight.w800)),
          const SizedBox(height: 6),
          Wrap(spacing: 8, runSpacing: 8, children: [for (final n in b.categoryNames) Chip(label: Text(n))]),
          const SizedBox(height: 14),
        ],
        if ((b.visitFee ?? 0) > 0) Text('Visit fee ${rs(b.visitFee!)}. Kaam ki qeemat mauqay par tay hogi, aap ki manzoori se.'),
        const SizedBox(height: 8),
        const Text('Payment kaam mukammal hone par cash mein.', style: TextStyle(color: Colors.black54)),
      ]),
      bottomNavigationBar: SafeArea(
        minimum: const EdgeInsets.fromLTRB(16, 0, 16, 12),
        child: Align(
          heightFactor: 1,
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 520),
            child: FilledButton.icon(
              style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(52), backgroundColor: c),
              icon: const Icon(Icons.event_available),
              label: const Text('Booking karein'),
              onPressed: b.typeSlug == null ? null : () => context.push('/book/${b.typeSlug}?store=${b.id}'),
            ),
          ),
        ),
      ),
    );
  }

  Widget _shop(Business b) {
    final c = hexColor(b.color);
    final w = context.screenWidth;
    final f = _filter.text.trim().toLowerCase();
    final shown =
        _products.where((p) => (_cat == null || p.categoryId == _cat) && (f.isEmpty || p.name.toLowerCase().contains(f))).toList();
    // Phone: one card per row. Laptop: as many columns as fit (each about 320 wide).
    final inner = (w > Breaks.maxContent ? Breaks.maxContent : w) - 2 * pagePadding(w);
    final cols = (inner / 320).floor().clamp(1, 4);
    const gap = 12.0;
    final cardW = cols == 1 ? inner : (inner - gap * (cols - 1)) / cols;
    final side = pageInsets(w);
    return Scaffold(
      appBar: AppBar(title: Text(b.name)),
      body: RefreshIndicator(
        onRefresh: _load,
        child: ListView(padding: pageInsets(w, top: 8, bottom: 24), children: [
          _top(b),
          const SizedBox(height: 12),
          Align(
            alignment: AlignmentDirectional.centerStart,
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 560),
              child: TextField(
                controller: _filter,
                onChanged: (_) => setState(() {}),
                decoration: const InputDecoration(prefixIcon: Icon(Icons.search), hintText: 'Is dukaan mein dhoondein', isDense: true),
              ),
            ),
          ),
          if (b.productCategories.length > 1) ...[
            const SizedBox(height: 10),
            Wrap(spacing: 8, runSpacing: 8, children: [
              ChoiceChip(label: const Text('Sab'), selected: _cat == null, onSelected: (_) => setState(() => _cat = null)),
              for (final pc in b.productCategories)
                ChoiceChip(
                  avatar: Icon(bizIcon(pc.icon ?? b.icon), size: 16, color: c),
                  label: Text(pc.name),
                  selected: _cat == pc.id,
                  onSelected: (_) => setState(() => _cat = _cat == pc.id ? null : pc.id),
                ),
            ]),
          ],
          const SizedBox(height: 10),
          if (shown.isEmpty)
            EmptyNote(_products.isEmpty ? 'Is dukaan ne abhi saman nahi dala.' : 'Yeh cheez is dukaan mein nahi mili.')
          else if (cols == 1)
            for (final p in shown) _productCard(p, c, b.isOpen)
          else
            Wrap(spacing: gap, runSpacing: gap, children: [
              for (final p in shown) SizedBox(width: cardW, child: _productCard(p, c, b.isOpen, margin: EdgeInsets.zero)),
            ]),
        ]),
      ),
      bottomNavigationBar: _cart.count == 0
          ? null
          : SafeArea(
              minimum: EdgeInsets.fromLTRB(side.left, 0, side.right, 12),
              child: Align(
                heightFactor: 1,
                child: ConstrainedBox(
                  constraints: const BoxConstraints(maxWidth: 560),
                  child: FilledButton(
                    style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(54), backgroundColor: c),
                    onPressed: () => _checkout(b),
                    child: Row(children: [
                      Text('${_cart.count} cheezein', style: const TextStyle(fontWeight: FontWeight.w700)),
                      const Spacer(),
                      Text('${rs(_cart.subtotal)}  ·  Aagay', style: const TextStyle(fontWeight: FontWeight.w800)),
                    ]),
                  ),
                ),
              ),
            ),
    );
  }

  Widget _productCard(Product p, Color c, bool open, {EdgeInsets margin = const EdgeInsets.only(bottom: 8)}) => Card(
        margin: margin,
        child: Padding(
          padding: const EdgeInsets.fromLTRB(14, 10, 8, 10),
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(p.name, style: const TextStyle(fontWeight: FontWeight.w800)),
            for (final v in p.variants)
              Row(children: [
                Expanded(
                  child: Text.rich(TextSpan(children: [
                    TextSpan(text: v.label.isEmpty ? '' : '${v.label}   ', style: const TextStyle(color: Colors.black54)),
                    TextSpan(text: rs(v.price), style: const TextStyle(fontWeight: FontWeight.w700)),
                  ])),
                ),
                if (!v.inStock)
                  const Padding(padding: EdgeInsets.all(12), child: Text('Khatam', style: TextStyle(color: Colors.black45)))
                else
                  _Stepper(
                    qty: _cart.qtyOf(v.id),
                    color: c,
                    busy: _busy.contains(v.id),
                    enabled: open,
                    onChange: (q) => _set(v, q),
                  ),
              ]),
          ]),
        ),
      );

  Future<void> _checkout(Business b) async {
    final id = await showModalBottomSheet<String>(
      context: context,
      isScrollControlled: true,
      showDragHandle: true,
      builder: (_) => _CheckoutSheet(storeId: b.id, cart: _cart, color: hexColor(b.color)),
    );
    if (id != null && mounted) context.pushReplacement('/order/$id?new=1');
  }
}

class _Stepper extends StatelessWidget {
  const _Stepper({required this.qty, required this.color, required this.busy, required this.enabled, required this.onChange});
  final int qty;
  final Color color;
  final bool busy;
  final bool enabled;
  final ValueChanged<int> onChange;
  @override
  Widget build(BuildContext context) {
    if (qty == 0) {
      return TextButton.icon(
        onPressed: enabled && !busy ? () => onChange(1) : null,
        icon: const Icon(Icons.add, size: 18),
        label: const Text('Daalein'),
        style: TextButton.styleFrom(foregroundColor: color),
      );
    }
    return Row(mainAxisSize: MainAxisSize.min, children: [
      IconButton(
          tooltip: 'Kam karein',
          onPressed: busy ? null : () => onChange(qty - 1),
          icon: const Icon(Icons.remove_circle_outline),
          color: color),
      SizedBox(width: 22, child: Text('$qty', textAlign: TextAlign.center, style: const TextStyle(fontWeight: FontWeight.w800))),
      IconButton(
          tooltip: 'Barhaein',
          onPressed: busy || qty >= 99 ? null : () => onChange(qty + 1),
          icon: const Icon(Icons.add_circle),
          color: color),
    ]);
  }
}

class _CheckoutSheet extends ConsumerStatefulWidget {
  const _CheckoutSheet({required this.storeId, required this.cart, required this.color});
  final String storeId;
  final Cart cart;
  final Color color;
  @override
  ConsumerState<_CheckoutSheet> createState() => _CheckoutSheetState();
}

class _CheckoutSheetState extends ConsumerState<_CheckoutSheet> {
  final _note = TextEditingController();
  bool _busy = false;

  @override
  void dispose() {
    _note.dispose();
    super.dispose();
  }

  Future<void> _pickAddress() async {
    final cur = ref.read(deliveryAddressProvider);
    final p = await context.push<PickedAddress>('/address', extra: cur);
    if (p != null) ref.read(deliveryAddressProvider.notifier).state = p;
  }

  Future<void> _place() async {
    final a = ref.read(deliveryAddressProvider);
    if (a == null) return _pickAddress();
    setState(() => _busy = true);
    try {
      final id = await ref
          .read(marketRepositoryProvider)
          .checkout(widget.storeId, address: a.text, lat: a.point.latitude, lng: a.point.longitude, note: _note.text.trim());
      if (mounted) Navigator.of(context).pop(id);
    } catch (e) {
      if (mounted) {
        setState(() => _busy = false);
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(friendlyError(e))));
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final a = ref.watch(deliveryAddressProvider);
    return Padding(
      padding: EdgeInsets.fromLTRB(20, 0, 20, 20 + MediaQuery.of(context).viewInsets.bottom),
      child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
        const Text('Order ki tasdeeq', style: TextStyle(fontSize: 18, fontWeight: FontWeight.w900)),
        const SizedBox(height: 10),
        for (final l in widget.cart.lines)
          Padding(
            padding: const EdgeInsets.symmetric(vertical: 2),
            child: Row(children: [
              Expanded(child: Text('${l.name}${l.label.isEmpty ? '' : ' (${l.label})'} × ${l.qty}')),
              Text(rs(l.qty * l.unitPrice)),
            ]),
          ),
        const Divider(),
        Row(children: [
          const Expanded(child: Text('Saman', style: TextStyle(fontWeight: FontWeight.w700))),
          Text(rs(widget.cart.subtotal), style: const TextStyle(fontWeight: FontWeight.w800)),
        ]),
        const Text('Delivery charges aur kul raqam order ke baad screen par nazar aayein gi.',
            style: TextStyle(color: Colors.black54, fontSize: 12.5)),
        const SizedBox(height: 12),
        ListTile(
          contentPadding: EdgeInsets.zero,
          leading: const Icon(Icons.place_outlined),
          title: Text(a?.text ?? 'Pata chunein', maxLines: 2, overflow: TextOverflow.ellipsis),
          trailing: TextButton(onPressed: _pickAddress, child: Text(a == null ? 'Chunein' : 'Badlein')),
        ),
        TextField(
            controller: _note,
            maxLength: 200,
            decoration: const InputDecoration(labelText: 'Dukaan ke liye note (ikhtiyari)', isDense: true)),
        const SizedBox(height: 4),
        const Row(children: [Icon(Icons.payments_outlined, size: 18), SizedBox(width: 6), Text('Payment: cash on delivery')]),
        const SizedBox(height: 14),
        FilledButton(
          style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(52), backgroundColor: widget.color),
          onPressed: _busy ? null : _place,
          child: _busy
              ? const SizedBox(width: 22, height: 22, child: CircularProgressIndicator(strokeWidth: 2.5, color: Colors.white))
              : Text(a == null ? 'Pata chunein' : 'Order bhejein'),
        ),
      ]),
    );
  }
}
