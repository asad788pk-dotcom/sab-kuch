import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../data/market.dart';
import '../data/market_providers.dart';
import 'widgets.dart';

typedef _NearbyKey = ({String slug, int? cat});

final _nearbyProvider = FutureProvider.autoDispose.family<List<Business>, _NearbyKey>((ref, k) {
  final p = ref.watch(searchPointProvider);
  return ref.watch(marketRepositoryProvider).nearby(k.slug, categoryId: k.cat, lat: p.latitude, lng: p.longitude);
});

/// One business type the admin switched on: a shop type (category chips + nearby shops) or a service type
/// (pick the work, then book a visit).
class ModuleScreen extends ConsumerStatefulWidget {
  const ModuleScreen({super.key, required this.slug, this.categoryId});
  final String slug;
  final int? categoryId;
  @override
  ConsumerState<ModuleScreen> createState() => _ModuleScreenState();
}

class _ModuleScreenState extends ConsumerState<ModuleScreen> {
  late int? _cat = widget.categoryId;

  @override
  Widget build(BuildContext context) {
    final types = ref.watch(bizTypesProvider);
    return types.when(
      loading: () => Scaffold(appBar: AppBar(), body: const Center(child: CircularProgressIndicator())),
      error: (e, _) => Scaffold(appBar: AppBar(), body: ErrorNote(e, onRetry: () => ref.invalidate(bizTypesProvider))),
      data: (all) {
        final t = all.where((x) => x.slug == widget.slug).firstOrNull;
        if (t == null || !t.live) {
          return Scaffold(
            appBar: AppBar(title: Text(t?.name ?? 'SAB KUCH')),
            body: const EmptyNote('Yeh service abhi aap ke shehar mein shuru nahi hui. Jald aa rahi hai.', icon: Icons.schedule),
          );
        }
        return t.kind == BizKind.service ? _service(t) : _shop(t);
      },
    );
  }

  Widget _header(BizType t, {String? extra}) => Container(
        padding: const EdgeInsets.all(16),
        decoration: BoxDecoration(color: t.tint.withValues(alpha: .08), borderRadius: BorderRadius.circular(16)),
        child: Row(children: [
          TintIcon(icon: bizIcon(t.icon), color: t.tint, size: 52),
          const SizedBox(width: 14),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(t.name, style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w900)),
              if (t.tagline != null) Text(t.tagline!, style: const TextStyle(color: Colors.black87)),
              if (extra != null) Text(extra, style: TextStyle(color: t.tint, fontWeight: FontWeight.w700, fontSize: 13)),
            ]),
          ),
        ]),
      );

  Widget _service(BizType t) {
    final key = (slug: t.slug, cat: null as int?);
    final pros = ref.watch(_nearbyProvider(key));
    final who = t.providerLabel ?? 'Mistri';
    return Scaffold(
      appBar: AppBar(title: Text(t.name)),
      body: RefreshIndicator(
        onRefresh: () => ref.refresh(_nearbyProvider(key).future),
        child: ListView(padding: const EdgeInsets.fromLTRB(16, 8, 16, 96), children: [
          _header(t, extra: t.visitFee > 0 ? 'Visit fee ${rs(t.visitFee)} se shuru, kaam ki qeemat $who mauqay par batayega' : null),
          const SizedBox(height: 16),
          const Text('Kya kaam hai?', style: TextStyle(fontWeight: FontWeight.w800, fontSize: 16)),
          const SizedBox(height: 8),
          GridView.count(
            crossAxisCount: 3,
            shrinkWrap: true,
            physics: const NeverScrollableScrollPhysics(),
            childAspectRatio: .95,
            children: [
              for (final c in t.categories)
                TypeTile(
                  label: c.name,
                  icon: bizIcon(c.icon ?? t.icon),
                  color: t.tint,
                  onTap: () => context.push('/book/${t.slug}?cat=${c.id}'),
                ),
            ],
          ),
          const SizedBox(height: 12),
          Text('Qareeb ke ${who.toLowerCase() == 'mistri' ? 'mistri' : who}', style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 16)),
          const SizedBox(height: 8),
          ...pros.when(
            loading: () => [const Padding(padding: EdgeInsets.all(24), child: Center(child: CircularProgressIndicator()))],
            error: (e, _) => [ErrorNote(e, onRetry: () => ref.invalidate(_nearbyProvider(key)))],
            data: (list) => list.isEmpty
                ? [EmptyNote('Abhi qareeb koi $who registered nahi. Booking bhejein, office aap ke liye intezam karega.', icon: Icons.engineering_outlined)]
                : [for (final b in list) BusinessCard(b: b, tint: t.tint, onTap: () => context.push('/b/${b.id}'))],
          ),
        ]),
      ),
      bottomNavigationBar: SafeArea(
        minimum: const EdgeInsets.fromLTRB(16, 0, 16, 12),
        child: FilledButton.icon(
          style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(52), backgroundColor: t.tint),
          icon: const Icon(Icons.event_available),
          label: Text('$who bulaein'),
          onPressed: () => context.push('/book/${t.slug}'),
        ),
      ),
    );
  }

  Widget _shop(BizType t) {
    final key = (slug: t.slug, cat: _cat);
    final shops = ref.watch(_nearbyProvider(key));
    return Scaffold(
      appBar: AppBar(
        title: Text(t.name),
        actions: [IconButton(tooltip: 'Dhoondein', icon: const Icon(Icons.search), onPressed: () => context.push('/search'))],
      ),
      body: RefreshIndicator(
        onRefresh: () => ref.refresh(_nearbyProvider(key).future),
        child: ListView(padding: const EdgeInsets.fromLTRB(16, 8, 16, 24), children: [
          _header(t, extra: t.minOrder > 0 ? 'Kam az kam order ${rs(t.minOrder)}' : null),
          if (t.categories.isNotEmpty) ...[
            const SizedBox(height: 12),
            SizedBox(
              height: 40,
              child: ListView(scrollDirection: Axis.horizontal, children: [
                Padding(
                  padding: const EdgeInsets.only(right: 8),
                  child: ChoiceChip(label: const Text('Sab'), selected: _cat == null, onSelected: (_) => setState(() => _cat = null)),
                ),
                for (final c in t.categories)
                  Padding(
                    padding: const EdgeInsets.only(right: 8),
                    child: ChoiceChip(
                      avatar: Icon(bizIcon(c.icon), size: 16, color: t.tint),
                      label: Text(c.name),
                      selected: _cat == c.id,
                      onSelected: (_) => setState(() => _cat = c.id),
                    ),
                  ),
              ]),
            ),
          ],
          const SizedBox(height: 12),
          const Text('Qareeb ki dukaanein', style: TextStyle(fontWeight: FontWeight.w800, fontSize: 16)),
          const SizedBox(height: 8),
          ...shops.when(
            loading: () => [const Padding(padding: EdgeInsets.all(24), child: Center(child: CircularProgressIndicator()))],
            error: (e, _) => [ErrorNote(e, onRetry: () => ref.invalidate(_nearbyProvider(key)))],
            data: (list) => list.isEmpty
                ? [const EmptyNote('Is ilaqay mein abhi koi dukaan nahi. Jald nayi dukaanein shamil hon gi.', icon: Icons.storefront_outlined)]
                : [for (final b in list) BusinessCard(b: b, tint: t.tint, onTap: () => context.push('/b/${b.id}'))],
          ),
          const SizedBox(height: 8),
          Text('Delivery sirf cash on delivery. Qeemat dukaan khud rakhti hai.', style: const TextStyle(color: Colors.black45, fontSize: 12)),
        ]),
      ),
    );
  }
}
