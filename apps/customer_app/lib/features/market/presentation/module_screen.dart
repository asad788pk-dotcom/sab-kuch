import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../app/responsive.dart';
import '../data/market.dart';
import '../data/market_providers.dart';
import 'widgets.dart';
import 'package:flutter_core/flutter_core.dart';

typedef _Key = ({String slug, int? cat});

final _nearbyProvider = FutureProvider.autoDispose.family<List<Business>, _Key>((ref, k) {
  final p = ref.watch(searchPointProvider);
  return ref.watch(marketRepositoryProvider).nearby(k.slug, categoryId: k.cat, lat: p.latitude, lng: p.longitude);
});

/// The shelf: saman from the nearby shops of this type (and this box with the boxes inside it).
final _shelfProvider = FutureProvider.autoDispose.family<List<Product>, _Key>((ref, k) {
  final p = ref.watch(searchPointProvider);
  return ref.watch(marketRepositoryProvider).browse(k.slug, categoryId: k.cat, lat: p.latitude, lng: p.longitude);
});

/// One business type the admin switched on, like a department of a big online store.
/// Its categories show as box buttons; a box with smaller boxes inside opens them the same way
/// (Cosmetics > Makeup > Lipstick). Under the boxes: the saman on nearby shelves (shops) or the nearby
/// providers (services). `/m/<type>?cat=<id>` opens one box directly (from search or the back button).
class ModuleScreen extends ConsumerWidget {
  const ModuleScreen({super.key, required this.slug, this.categoryId});
  final String slug;
  final int? categoryId;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final types = ref.watch(bizTypesProvider);
    return types.when(
      loading: () => Scaffold(appBar: AppBar(), body: const Center(child: CircularProgressIndicator())),
      error: (e, _) => Scaffold(appBar: AppBar(), body: ErrorNote(e, onRetry: () => ref.invalidate(bizTypesProvider))),
      data: (all) {
        final t = all.where((x) => x.slug == slug).firstOrNull;
        if (t == null || !t.live) {
          return Scaffold(
            appBar: AppBar(title: Text(t?.name ?? 'SAB KUCH')),
            body: EmptyNote(tx('This service has not started in your city yet. Coming soon.', 'یہ سروس ابھی آپ کے شہر میں شروع نہیں ہوئی۔ جلد آ رہی ہے۔'), icon: Icons.schedule),
          );
        }
        final path = categoryId == null ? const <BizCategory>[] : t.pathTo(categoryId!);
        return _Department(t: t, path: path);
      },
    );
  }
}

class _Department extends ConsumerWidget {
  const _Department({required this.t, required this.path});
  final BizType t;
  /// The boxes opened so far, top first ([] = the whole business type).
  final List<BizCategory> path;

  BizCategory? get _here => path.lastOrNull;
  List<BizCategory> get _boxes => _here == null ? t.categories : _here!.children;
  bool get _service => t.kind == BizKind.service;
  String get _who => t.providerLabel ?? tx('Technician', 'مستری');

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final w = context.screenWidth;
    final wide = w >= 600;
    final key = (slug: t.slug, cat: _here?.id);
    final title = _here?.name ?? t.name;
    final nearby = ref.watch(_nearbyProvider(key));
    final shelf = _service ? null : ref.watch(_shelfProvider(key));
    final bookPath = '/book/${t.slug}${_here == null ? '' : '?cat=${_here!.id}'}';

    return Scaffold(
      appBar: AppBar(
        title: Text(title),
        actions: [
          if (!context.isWide) IconButton(tooltip: tx('Search', 'ڈھونڈیں'), icon: const Icon(Icons.search), onPressed: () => context.push('/search')),
        ],
      ),
      body: RefreshIndicator(
        onRefresh: () async {
          ref.invalidate(bizTypesProvider);
          ref.invalidate(_nearbyProvider(key));
          if (!_service) ref.invalidate(_shelfProvider(key));
        },
        child: ListView(padding: pageInsets(w, top: 8, bottom: _service ? 96 : 24), children: [
          if (path.isNotEmpty) ...[_crumbs(context), const SizedBox(height: 8)],
          _header(),
          if (_boxes.isNotEmpty) ...[
            const SizedBox(height: 16),
            _Title(_service ? tx('What is the job?', 'کیا کام ہے؟') : (_here == null ? tx('Categories', 'قسمیں') : tx('$title categories', '$title کی قسمیں')),
                note: _service ? tx('Choose the job, then the time and address', 'کام چنیں، پھر وقت اور پتہ') : null),
            const SizedBox(height: 10),
            AutoGrid(
              tile: wide ? 165 : 110,
              aspect: wide ? 1 : .86,
              gap: wide ? 14 : 10,
              children: [
                for (final c in _boxes)
                  CategoryBox(
                    label: c.name,
                    icon: bizIcon(c.icon ?? t.icon),
                    color: t.tint,
                    imageUrl: c.imageUrl,
                    subtitle: c.children.isNotEmpty
                        ? tx('${c.children.length} categories', '${c.children.length} قسمیں')
                        : (_service && (c.visitFee ?? 0) > 0 && wide ? tx('Visit ${rs(c.visitFee!)}', 'وزٹ ${rs(c.visitFee!)}') : null),
                    onTap: () => context.push(
                        c.children.isEmpty && _service ? '/book/${t.slug}?cat=${c.id}' : '/m/${t.slug}?cat=${c.id}'),
                  ),
              ],
            ),
          ],
          if (shelf != null) ...[
            const SizedBox(height: 20),
            _Title(_here == null ? tx('Items from nearby shops', 'قریب کی دکانوں کا سامان') : tx('$title: items', '$title: سامان'), note: tx('Tap to open the shop', 'دبائیں تو دکان کھلے گی')),
            const SizedBox(height: 10),
            ...shelf.when(
              loading: () => [const _Loading()],
              error: (e, _) => [ErrorNote(e, onRetry: () => ref.invalidate(_shelfProvider(key)))],
              data: (list) => list.isEmpty
                  ? [EmptyNote(tx('No nearby shop has added items of this kind yet.', 'اس قسم کا سامان ابھی قریب کی کسی دکان نے نہیں ڈالا۔'), icon: Icons.inventory_2_outlined)]
                  : [
                      AutoGrid(
                        tile: wide ? 200 : 160,
                        min: 2,
                        max: 7,
                        extentHeight: wide ? 250 : 230,
                        children: [
                          for (final p in list)
                            ProductTile(
                              p: p,
                              color: t.tint,
                              icon: bizIcon(_iconFor(p.categoryId) ?? t.icon),
                              onTap: p.storeId == null ? () {} : () => context.push('/b/${p.storeId}?q=${Uri.encodeQueryComponent(p.name)}'),
                            ),
                        ],
                      ),
                    ],
            ),
          ],
          const SizedBox(height: 20),
          _Title(_service ? tx('Nearby $_who', 'قریب کے $_who') : tx('Nearby shops', 'قریب کی دکانیں')),
          const SizedBox(height: 10),
          ...nearby.when(
            loading: () => [const _Loading()],
            error: (e, _) => [ErrorNote(e, onRetry: () => ref.invalidate(_nearbyProvider(key)))],
            data: (list) => list.isEmpty
                ? [
                    EmptyNote(
                      _service
                          ? tx('No $_who is registered nearby yet. Send a booking and the office will arrange one for you.', 'ابھی قریب کوئی $_who رجسٹرڈ نہیں۔ بکنگ بھیجیں، آفس آپ کے لیے انتظام کرے گا۔')
                          : tx('No shops in this area yet. New shops will join soon.', 'اس علاقے میں ابھی کوئی دکان نہیں۔ جلد نئی دکانیں شامل ہوں گی۔'),
                      icon: _service ? Icons.engineering_outlined : Icons.storefront_outlined,
                    ),
                  ]
                : [
                    AutoGrid(
                      tile: 380,
                      min: 1,
                      max: 4,
                      extentHeight: 96,
                      gap: 10,
                      children: [
                        for (final b in list)
                          BusinessCard(b: b, tint: t.tint, margin: EdgeInsets.zero, onTap: () => context.push('/b/${b.id}')),
                      ],
                    ),
                  ],
          ),
          if (!_service) ...[
            const SizedBox(height: 10),
            Text(tx('Delivery is by our own riders. Payment is cash on delivery. The shop sets its own prices.', 'ڈیلیوری ہمارے اپنے رائیڈر کرتے ہیں۔ ادائیگی کیش آن ڈیلیوری۔ قیمت دکان خود رکھتی ہے۔'),
                style: TextStyle(color: Colors.black45, fontSize: 12)),
          ],
        ]),
      ),
      bottomNavigationBar: !_service
          ? null
          : SafeArea(
              minimum: EdgeInsets.fromLTRB(pageInsets(w).left, 0, pageInsets(w).right, 12),
              child: Align(
                heightFactor: 1,
                child: ConstrainedBox(
                  constraints: const BoxConstraints(maxWidth: 520),
                  child: FilledButton.icon(
                    style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(52), backgroundColor: t.tint),
                    icon: const Icon(Icons.event_available),
                    label: Text(_here == null ? tx('Call a $_who', '$_who بلائیں') : tx('${_here!.name}: call a $_who', '${_here!.name}: $_who بلائیں')),
                    onPressed: () => context.push(bookPath),
                  ),
                ),
              ),
            ),
    );
  }

  String? _iconFor(int? catId) {
    if (catId == null) return null;
    final p = t.pathTo(catId);
    return p.isEmpty ? null : (p.last.icon ?? p.first.icon);
  }

  /// "Grocery › Atta, Chawal, Daal › Chawal": tap a name to go up to it.
  Widget _crumbs(BuildContext context) {
    final items = <(String, String)>[
      (t.name, '/m/${t.slug}'),
      for (final c in path) (c.name, '/m/${t.slug}?cat=${c.id}'),
    ];
    return Wrap(crossAxisAlignment: WrapCrossAlignment.center, children: [
      for (final (i, (name, link)) in items.indexed) ...[
        if (i > 0) const Icon(Icons.chevron_right, size: 18, color: Colors.black38),
        if (i == items.length - 1)
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 4, vertical: 6),
            child: Text(name, style: const TextStyle(fontWeight: FontWeight.w800)),
          )
        else
          InkWell(
            borderRadius: BorderRadius.circular(6),
            onTap: () {
              // Go back up to that box if it is the page below; otherwise open it.
              final up = items.length - 1 - i;
              final nav = Navigator.of(context);
              var popped = 0;
              while (popped < up && nav.canPop()) {
                nav.pop();
                popped++;
              }
              if (popped < up) context.push(link);
            },
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 4, vertical: 6),
              child: Text(name, style: TextStyle(color: t.tint, fontWeight: FontWeight.w700)),
            ),
          ),
      ],
    ]);
  }

  Widget _header() {
    final extra = _service
        ? (t.visitFee > 0 ? tx('Visit fee from ${rs(_here?.visitFee ?? t.visitFee)}; the $_who will tell the job price on the spot', 'وزٹ فیس ${rs(_here?.visitFee ?? t.visitFee)} سے شروع، کام کی قیمت $_who موقع پر بتائے گا') : null)
        : (t.minOrder > 0 ? tx('Minimum order ${rs(t.minOrder)}', 'کم از کم آرڈر ${rs(t.minOrder)}') : null);
    return Container(
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(color: t.tint.withValues(alpha: .08), borderRadius: BorderRadius.circular(16)),
      child: Row(children: [
        TintIcon(icon: bizIcon(_here?.icon ?? t.icon), color: t.tint, size: 52),
        const SizedBox(width: 14),
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(_here?.name ?? t.name, style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w900)),
            if (_here == null && t.tagline != null) Text(t.tagline!, style: const TextStyle(color: Colors.black87)),
            if (_here != null) Text(t.name, style: const TextStyle(color: Colors.black54)),
            if (extra != null) Text(extra, style: TextStyle(color: t.tint, fontWeight: FontWeight.w700, fontSize: 13)),
          ]),
        ),
      ]),
    );
  }
}

class _Title extends StatelessWidget {
  const _Title(this.text, {this.note});
  final String text;
  final String? note;
  @override
  Widget build(BuildContext context) => Wrap(crossAxisAlignment: WrapCrossAlignment.end, spacing: 10, children: [
        Text(text, style: const TextStyle(fontWeight: FontWeight.w900, fontSize: 17)),
        if (note != null)
          Padding(padding: const EdgeInsets.only(bottom: 2), child: Text(note!, style: const TextStyle(color: Colors.black45, fontSize: 12.5))),
      ]);
}

class _Loading extends StatelessWidget {
  const _Loading();
  @override
  Widget build(BuildContext context) => const Padding(padding: EdgeInsets.all(24), child: Center(child: CircularProgressIndicator()));
}
