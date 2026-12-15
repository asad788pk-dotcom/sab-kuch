import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_core/flutter_core.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../app/responsive.dart';
import '../data/market.dart';
import '../data/market_providers.dart';
import 'widgets.dart';

/// One search box for everything: business types, services (plumber, AC), shops and products.
class SearchScreen extends ConsumerStatefulWidget {
  const SearchScreen({super.key, this.initial});
  final String? initial;
  @override
  ConsumerState<SearchScreen> createState() => _SearchScreenState();
}

class _SearchScreenState extends ConsumerState<SearchScreen> {
  late final _q = TextEditingController(text: widget.initial ?? '');
  Timer? _debounce;
  SearchResult? _res;
  Object? _error;
  bool _busy = false;
  int _seq = 0;

  static const _ideas = ['Plumber', 'Electrician', 'AC', 'Rice', 'Milk', 'Vegetables', 'Plastic', 'Lipstick'];

  @override
  void initState() {
    super.initState();
    if (_q.text.trim().length >= 2) _run();
  }

  @override
  void dispose() {
    _debounce?.cancel();
    _q.dispose();
    super.dispose();
  }

  void _changed(String _) {
    _debounce?.cancel();
    _debounce = Timer(const Duration(milliseconds: 350), _run);
    setState(() {});
  }

  Future<void> _run() async {
    final q = _q.text.trim();
    if (q.length < 2) {
      setState(() => _res = null);
      return;
    }
    final my = ++_seq;
    setState(() => _busy = true);
    try {
      final p = ref.read(searchPointProvider);
      final r = await ref.read(marketRepositoryProvider).search(q, lat: p.latitude, lng: p.longitude);
      if (my == _seq && mounted) setState(() => (_res = r, _error = null));
    } catch (e) {
      if (my == _seq && mounted) setState(() => _error = e);
    } finally {
      if (my == _seq && mounted) setState(() => _busy = false);
    }
  }

  void _pick(String s) {
    _q.text = s;
    _q.selection = TextSelection.collapsed(offset: s.length);
    _run();
  }

  @override
  Widget build(BuildContext context) {
    final r = _res;
    return Scaffold(
      appBar: AppBar(
        titleSpacing: 0,
        title: TextField(
          controller: _q,
          autofocus: true,
          textInputAction: TextInputAction.search,
          onChanged: _changed,
          onSubmitted: (_) => _run(),
          decoration: InputDecoration(
            hintText: tx('Search medicine, items, shops or technicians', 'دوائی، سامان، دکان یا مستری ڈھونڈیں'),
            border: InputBorder.none,
            suffixIcon: _q.text.isEmpty
                ? null
                : IconButton(tooltip: tx('Clear', 'صاف کریں'), icon: const Icon(Icons.close), onPressed: () {
                      _q.clear();
                      _changed('');
                    }),
          ),
        ),
        bottom: _busy ? const PreferredSize(preferredSize: Size.fromHeight(2), child: LinearProgressIndicator(minHeight: 2)) : null,
      ),
      body: ListView(padding: pageInsets(context.screenWidth, top: 8), children: [
        if (_q.text.trim().length < 2) ...[
          Text(tx('People search for', 'لوگ یہ ڈھونڈتے ہیں'), style: TextStyle(fontWeight: FontWeight.w800)),
          const SizedBox(height: 8),
          Wrap(spacing: 8, runSpacing: 8, children: [
            for (final s in _ideas) ActionChip(label: Text(s), onPressed: () => _pick(s)),
          ]),
          const SizedBox(height: 16),
          Text(tx('Need medicine? Send a prescription with "Order medicine" on Home.', 'دوائی چاہیے؟ ہوم پر "دوائی منگوائیں" سے نسخہ بھیجیں۔'), style: TextStyle(color: Colors.black54)),
        ] else if (_error != null && r == null)
          ErrorNote(_error!, onRetry: _run)
        else if (r != null && r.isEmpty && !_busy)
          EmptyNote(tx('Nothing found for "${_q.text.trim()}". Try another word.', '"${_q.text.trim()}" کا کچھ نہیں ملا۔ دوسرے لفظ سے ڈھونڈیں۔'))
        else if (r != null) ..._results(r),
      ]),
    );
  }

  List<Widget> _results(SearchResult r) => [
        if (r.types.isNotEmpty || r.categories.isNotEmpty) ...[
          _Head(tx('Categories and services', 'قسمیں اور سروسز')),
          for (final t in r.types)
            ListTile(
              contentPadding: EdgeInsets.zero,
              leading: TintIcon(icon: bizIcon(t.icon), color: t.tint, size: 40),
              title: Text(t.name, style: const TextStyle(fontWeight: FontWeight.w700)),
              subtitle: t.tagline == null ? null : Text(t.tagline!),
              onTap: () => context.push('/m/${t.slug}'),
            ),
          for (final c in r.categories)
            ListTile(
              contentPadding: EdgeInsets.zero,
              leading: TintIcon(icon: bizIcon(c.icon), color: hexColor(c.color), size: 40),
              title: Text(c.name, style: const TextStyle(fontWeight: FontWeight.w700)),
              subtitle: Text(c.kind == BizKind.service ? tx('${c.typeName} · call home', '${c.typeName} · گھر بلائیں') : c.typeName),
              onTap: () => context.push(c.kind == BizKind.service ? '/book/${c.typeSlug}?cat=${c.id}' : '/m/${c.typeSlug}?cat=${c.id}'),
            ),
        ],
        if (r.businesses.isNotEmpty) ...[
          _Head(tx('Shops and technicians', 'دکانیں اور مستری')),
          AutoGrid(
            tile: 380,
            min: 1,
            max: 4,
            extentHeight: 96,
            gap: 10,
            children: [for (final b in r.businesses) BusinessCard(b: b, margin: EdgeInsets.zero, onTap: () => context.push('/b/${b.id}'))],
          ),
        ],
        if (r.products.isNotEmpty) ...[
          _Head(tx('Items', 'سامان')),
          AutoGrid(
            tile: context.screenWidth >= 600 ? 200 : 160,
            min: 2,
            max: 7,
            extentHeight: context.screenWidth >= 600 ? 250 : 230,
            children: [
              for (final p in r.products)
                ProductTile(
                  p: p,
                  color: SkColors.brand,
                  icon: Icons.shopping_bag_outlined,
                  onTap: p.storeId == null ? () {} : () => context.push('/b/${p.storeId}?q=${Uri.encodeQueryComponent(p.name)}'),
                ),
            ],
          ),
        ],
      ];
}

class _Head extends StatelessWidget {
  const _Head(this.text);
  final String text;
  @override
  Widget build(BuildContext context) =>
      Padding(padding: const EdgeInsets.fromLTRB(0, 12, 0, 6), child: Text(text, style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 15)));
}
