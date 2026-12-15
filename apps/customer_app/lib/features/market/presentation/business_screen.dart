import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_core/flutter_core.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../app/responsive.dart';
import '../../photos/photo_chat.dart';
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

  /// A big shop (more than the first 180 items): more pages load on request, and a search asks the server,
  /// so nothing in the shop stays out of reach.
  bool get _big => _products.length >= 180 && _products.length % 30 == 0;
  bool _moreDone = false, _moreBusy = false;
  List<Product>? _hits;
  String _hitsFor = '';
  Timer? _searchWait;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _searchWait?.cancel();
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
      if (mounted) setState(() => (_b = b, _products = products, _cart = cart, _moreDone = false, _hits = null));
      if (_filter.text.trim().length >= 2) _onSearch(_filter.text);
    } catch (e) {
      if (mounted) setState(() => _error = e);
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  void _onSearch(String text) {
    setState(() {});
    final q = text.trim();
    _searchWait?.cancel();
    if (!_big || q.length < 2) {
      if (_hits != null) setState(() => _hits = null);
      return;
    }
    _searchWait = Timer(const Duration(milliseconds: 400), () async {
      try {
        final r = await ref.read(marketRepositoryProvider).searchProducts(widget.id, q);
        if (mounted && _filter.text.trim() == q) setState(() => (_hits = r, _hitsFor = q));
      } catch (_) {/* the shop's loaded items still show */}
    });
  }

  Future<void> _loadMore() async {
    if (_moreBusy) return;
    setState(() => _moreBusy = true);
    try {
      final next = await ref.read(marketRepositoryProvider).productsPage(widget.id, _products.length ~/ 30 + 1);
      final have = {for (final p in _products) p.id};
      if (mounted) {
        setState(() {
          _products = [..._products, for (final p in next) if (!have.contains(p.id)) p];
          _moreDone = next.length < 30;
        });
      }
    } catch (e) {
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(friendlyError(e))));
    } finally {
      if (mounted) setState(() => _moreBusy = false);
    }
  }

  /// Back from "Meri cart": quantities may have changed there (or the order went).
  Future<void> _reloadCart() async {
    try {
      final c = await ref.read(marketRepositoryProvider).cart(widget.id);
      if (mounted) setState(() => _cart = c);
    } catch (_) {}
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
        body: _loading ? const Center(child: CircularProgressIndicator()) : ErrorNote(_error ?? tx('Not found', 'نہیں ملا'), onRetry: _load),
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
            if (!b.isOpen) Text(tx('Closed now', 'ابھی بند ہے'), style: TextStyle(color: SkColors.warn, fontWeight: FontWeight.w700)),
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
          Text(tx('Medicine is ordered by prescription. A pharmacist checks every medicine personally.', 'دوائی نسخے کے ذریعے ملتی ہے۔ فارماسسٹ ہر دوائی خود چیک کرتا ہے۔')),
          const SizedBox(height: 12),
          FilledButton.icon(
            onPressed: () => context.push('/rx/new?kind=prescription'),
            icon: const Icon(Icons.photo_camera_outlined),
            label: Text(tx('Send prescription', 'نسخہ بھیجیں')),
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
          Text(tx('Services offered', 'یہ کام کرتے ہیں'), style: TextStyle(fontWeight: FontWeight.w800)),
          const SizedBox(height: 6),
          Wrap(spacing: 8, runSpacing: 8, children: [for (final n in b.categoryNames) Chip(label: Text(n))]),
          const SizedBox(height: 14),
        ],
        if ((b.visitFee ?? 0) > 0) Text(tx('Visit fee ${rs(b.visitFee!)}. The job price will be agreed on the spot, with your approval.', 'وزٹ فیس ${rs(b.visitFee!)}۔ کام کی قیمت موقع پر طے ہوگی، آپ کی منظوری سے۔')),
        const SizedBox(height: 8),
        Text(tx('Payment in cash when the job is done.', 'ادائیگی کام مکمل ہونے پر کیش میں۔'), style: TextStyle(color: Colors.black54)),
        const SizedBox(height: 16),
        Text(tx('Want to ask first? Send a photo of the problem and ask.', 'پہلے پوچھنا ہے؟ مسئلے کی تصویر بھیج کر پوچھیں۔'), style: TextStyle(color: Colors.black54)),
        const SizedBox(height: 6),
        Align(alignment: AlignmentDirectional.centerStart, child: PhotoChatButton(topic: 'shop', id: b.id, label: tx('Ask with a photo', 'تصویر بھیج کر پوچھیں'))),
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
              label: Text(tx('Book now', 'بکنگ کریں')),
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
    final hits = _hits != null && _hitsFor == _filter.text.trim() ? _hits! : null;
    final shown = [
      for (final p in hits ?? _products)
        if ((_cat == null || p.categoryId == _cat) && (hits != null || f.isEmpty || p.name.toLowerCase().contains(f))) p
    ];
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
                onChanged: _onSearch,
                decoration: InputDecoration(prefixIcon: Icon(Icons.search), hintText: tx('Search in this shop', 'اس دکان میں ڈھونڈیں'), isDense: true),
              ),
            ),
          ),
          if (b.productCategories.length > 1) ...[
            const SizedBox(height: 10),
            Wrap(spacing: 8, runSpacing: 8, children: [
              ChoiceChip(label: Text(tx('All', 'سب')), selected: _cat == null, onSelected: (_) => setState(() => _cat = null)),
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
          Wrap(crossAxisAlignment: WrapCrossAlignment.center, spacing: 8, children: [
            Text(tx("Can't see what you need?", 'جو چیز چاہیے وہ نہیں دکھ رہی؟'), style: TextStyle(color: Colors.black54)),
            PhotoChatButton(topic: 'shop', id: b.id, label: tx('Ask with a photo', 'تصویر بھیج کر پوچھیں')),
          ]),
          const SizedBox(height: 10),
          if (shown.isEmpty)
            EmptyNote(_products.isEmpty ? tx('This shop has not added items yet.', 'اس دکان نے ابھی سامان نہیں ڈالا۔') : tx('This item was not found in this shop.', 'یہ چیز اس دکان میں نہیں ملی۔'))
          else if (cols == 1)
            for (final p in shown) _productCard(p, c, b.isOpen)
          else
            Wrap(spacing: gap, runSpacing: gap, children: [
              for (final p in shown) SizedBox(width: cardW, child: _productCard(p, c, b.isOpen, margin: EdgeInsets.zero)),
            ]),
          if (_big && !_moreDone && hits == null && f.isEmpty)
            Padding(
              padding: const EdgeInsets.only(top: 14),
              child: Center(
                child: OutlinedButton.icon(
                  onPressed: _moreBusy ? null : _loadMore,
                  icon: _moreBusy
                      ? const SizedBox(width: 16, height: 16, child: CircularProgressIndicator(strokeWidth: 2))
                      : const Icon(Icons.expand_more),
                  label: Text(tx('See more items', 'اور سامان دیکھیں')),
                ),
              ),
            ),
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
                    onPressed: () => context.push('/cart').then((_) => _reloadCart()),
                    child: Row(children: [
                      Text(tx('${_cart.count} items', '${_cart.count} چیزیں'), style: const TextStyle(fontWeight: FontWeight.w700)),
                      const Spacer(),
                      Text(tx('${rs(_cart.subtotal)}  ·  View cart', '${rs(_cart.subtotal)}  ·  کارٹ دیکھیں'), style: const TextStyle(fontWeight: FontWeight.w800)),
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
            if (p.imageUrl != null)
              Padding(
                padding: const EdgeInsets.only(right: 6, bottom: 8),
                child: GestureDetector(
                  onTap: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => PhotoFullScreen(url: p.imageUrl!))),
                  child: ClipRRect(
                    borderRadius: BorderRadius.circular(10),
                    child: Image.network(p.imageUrl!,
                        height: 150, width: double.infinity, fit: BoxFit.cover, errorBuilder: (_, __, ___) => const SizedBox.shrink()),
                  ),
                ),
              ),
            Text(p.name, style: const TextStyle(fontWeight: FontWeight.w800)),
            // The shop added this item without a rate: the customer asks the shop (photo chat), the shop answers.
            if (p.variants.isEmpty)
              Padding(
                padding: const EdgeInsets.only(top: 6, right: 6),
                child: Wrap(spacing: 8, crossAxisAlignment: WrapCrossAlignment.center, children: [
                  Text(tx('Ask the shop for the rate', 'ریٹ دکان سے پوچھیں'), style: TextStyle(color: Colors.black54)),
                  PhotoChatButton(topic: 'shop', id: widget.id, label: tx('Ask price', 'قیمت پوچھیں'), draft: tx('${p.name}: what is the price? Is it available?', '${p.name}: اس کی قیمت کیا ہے؟ موجود ہے؟')),
                ]),
              ),
            for (final v in p.variants)
              Row(children: [
                Expanded(
                  child: Text.rich(TextSpan(children: [
                    TextSpan(text: v.label.isEmpty ? '' : '${v.label}   ', style: const TextStyle(color: Colors.black54)),
                    TextSpan(text: rs(v.price), style: const TextStyle(fontWeight: FontWeight.w700)),
                  ])),
                ),
                if (!v.inStock)
                  Padding(padding: EdgeInsets.all(12), child: Text(tx('Out of stock', 'ختم'), style: TextStyle(color: Colors.black45)))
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
        label: Text(tx('Add', 'ڈالیں')),
        style: TextButton.styleFrom(foregroundColor: color),
      );
    }
    return Row(mainAxisSize: MainAxisSize.min, children: [
      IconButton(
          tooltip: tx('Decrease', 'کم کریں'),
          onPressed: busy ? null : () => onChange(qty - 1),
          icon: const Icon(Icons.remove_circle_outline),
          color: color),
      SizedBox(width: 22, child: Text('$qty', textAlign: TextAlign.center, style: const TextStyle(fontWeight: FontWeight.w800))),
      IconButton(
          tooltip: tx('Increase', 'بڑھائیں'),
          onPressed: busy || qty >= 99 ? null : () => onChange(qty + 1),
          icon: const Icon(Icons.add_circle),
          color: color),
    ]);
  }
}
