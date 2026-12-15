import 'package:flutter/material.dart';
import 'package:flutter_core/flutter_core.dart';

import '../data/market.dart';

String rs(num v) => 'Rs ${v.toStringAsFixed(v == v.roundToDouble() ? 0 : 2)}';

/// A round tinted icon, the look shared by every business type and category.
class TintIcon extends StatelessWidget {
  const TintIcon({super.key, required this.icon, required this.color, this.size = 48});
  final IconData icon;
  final Color color;
  final double size;
  @override
  Widget build(BuildContext context) => Container(
        width: size,
        height: size,
        decoration: BoxDecoration(color: color.withValues(alpha: .12), borderRadius: BorderRadius.circular(size * .32)),
        child: Icon(icon, color: color, size: size * .52),
      );
}

/// One business type on the home grid ("Grocery", "Ghar ki services" ...).
class TypeTile extends StatelessWidget {
  const TypeTile({super.key, required this.label, required this.icon, required this.color, required this.onTap, this.badge});
  final String label;
  final IconData icon;
  final Color color;
  final VoidCallback onTap;
  final String? badge;
  @override
  Widget build(BuildContext context) => Semantics(
        button: true,
        label: label,
        child: InkWell(
          borderRadius: BorderRadius.circular(16),
          onTap: onTap,
          child: Padding(
            padding: const EdgeInsets.symmetric(vertical: 6),
            child: Column(mainAxisSize: MainAxisSize.min, children: [
              Stack(clipBehavior: Clip.none, children: [
                TintIcon(icon: icon, color: color, size: 56),
                if (badge != null)
                  Positioned(
                    right: -6,
                    top: -6,
                    child: Container(
                      padding: const EdgeInsets.symmetric(horizontal: 5, vertical: 1),
                      decoration: BoxDecoration(color: color, borderRadius: BorderRadius.circular(8)),
                      child: Text(badge!, style: const TextStyle(color: Colors.white, fontSize: 9, fontWeight: FontWeight.w800)),
                    ),
                  ),
              ]),
              const SizedBox(height: 6),
              Text(label, maxLines: 2, textAlign: TextAlign.center, overflow: TextOverflow.ellipsis,
                  style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w700, height: 1.15)),
            ]),
          ),
        ),
      );
}

/// A box button (category tile), the way big online stores show their departments: a tinted picture area with a
/// large icon (or the admin's picture), and the name under it. Used for business types, their categories and the
/// smaller categories inside them.
class CategoryBox extends StatelessWidget {
  const CategoryBox({
    super.key, required this.label, required this.icon, required this.color, required this.onTap, this.subtitle, this.badge, this.imageUrl,
  });
  final String label;
  final IconData icon;
  final Color color;
  final VoidCallback onTap;
  final String? subtitle;
  final String? badge;
  final String? imageUrl;
  @override
  Widget build(BuildContext context) => Semantics(
        button: true,
        label: label,
        excludeSemantics: true,
        child: Material(
          color: Colors.white,
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16), side: const BorderSide(color: SkColors.line)),
          clipBehavior: Clip.antiAlias,
          child: InkWell(
            onTap: onTap,
            hoverColor: color.withValues(alpha: .06),
            child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
              Expanded(
                child: Stack(fit: StackFit.expand, children: [
                  Container(
                    margin: const EdgeInsets.fromLTRB(8, 8, 8, 0),
                    decoration: BoxDecoration(color: color.withValues(alpha: .10), borderRadius: BorderRadius.circular(12)),
                    child: imageUrl == null
                        ? LayoutBuilder(builder: (_, c) => Icon(icon, color: color, size: (c.biggest.shortestSide * .5).clamp(24.0, 64.0)))
                        : ClipRRect(
                            borderRadius: BorderRadius.circular(12),
                            child: Image.network(imageUrl!, fit: BoxFit.cover,
                                errorBuilder: (_, __, ___) => Icon(icon, color: color, size: 40)),
                          ),
                  ),
                  if (badge != null)
                    Positioned(
                      right: 12,
                      top: 12,
                      child: Container(
                        padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                        decoration: BoxDecoration(color: color, borderRadius: BorderRadius.circular(8)),
                        child: Text(badge!, style: const TextStyle(color: Colors.white, fontSize: 10, fontWeight: FontWeight.w800)),
                      ),
                    ),
                ]),
              ),
              Padding(
                padding: const EdgeInsets.fromLTRB(8, 7, 8, 9),
                child: Column(mainAxisSize: MainAxisSize.min, children: [
                  Text(label,
                      maxLines: 2,
                      textAlign: TextAlign.center,
                      overflow: TextOverflow.ellipsis,
                      style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w800, height: 1.15, color: SkColors.plum)),
                  if (subtitle != null)
                    Text(subtitle!,
                        maxLines: 1,
                        textAlign: TextAlign.center,
                        overflow: TextOverflow.ellipsis,
                        style: TextStyle(fontSize: 11.5, color: color, fontWeight: FontWeight.w600)),
                ]),
              ),
            ]),
          ),
        ),
      );
}

/// One item on a shelf (saman from a nearby shop): picture or icon, name, price, and which shop sells it.
class ProductTile extends StatelessWidget {
  const ProductTile({super.key, required this.p, required this.color, required this.icon, required this.onTap});
  final Product p;
  final Color color;
  final IconData icon;
  final VoidCallback onTap;
  @override
  Widget build(BuildContext context) {
    final cut = p.listPrice != null && p.price != null && p.listPrice! > p.price!;
    final dist = p.distanceM == null ? '' : Business(id: '', name: '', distanceM: p.distanceM).distance;
    return Material(
      color: Colors.white,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16), side: const BorderSide(color: SkColors.line)),
      clipBehavior: Clip.antiAlias,
      child: InkWell(
        onTap: onTap,
        hoverColor: color.withValues(alpha: .05),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Expanded(
            child: Container(
              width: double.infinity,
              margin: const EdgeInsets.all(8),
              decoration: BoxDecoration(color: color.withValues(alpha: .08), borderRadius: BorderRadius.circular(12)),
              child: p.imageUrl == null
                  ? Icon(icon, color: color.withValues(alpha: .7), size: 44)
                  : ClipRRect(
                      borderRadius: BorderRadius.circular(12),
                      child: Image.network(p.imageUrl!, fit: BoxFit.cover, errorBuilder: (_, __, ___) => Icon(icon, color: color, size: 44)),
                    ),
            ),
          ),
          Padding(
            padding: const EdgeInsets.fromLTRB(10, 0, 10, 10),
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(p.name, maxLines: 2, overflow: TextOverflow.ellipsis, style: const TextStyle(fontWeight: FontWeight.w800, height: 1.2)),
              const SizedBox(height: 4),
              if (p.price == null)
                // Added by the shop without a rate: tapping opens the shop, where "Qeemat poochein" asks it.
                Text(tx('Ask price', 'قیمت پوچھیں'), style: TextStyle(color: color, fontWeight: FontWeight.w800, fontSize: 14))
              else
                Wrap(spacing: 6, crossAxisAlignment: WrapCrossAlignment.center, children: [
                  Text(rs(p.price!), style: const TextStyle(fontWeight: FontWeight.w900, fontSize: 15)),
                  if (cut)
                    Text(rs(p.listPrice!),
                        style: const TextStyle(color: Colors.black45, fontSize: 12, decoration: TextDecoration.lineThrough)),
                ]),
              const SizedBox(height: 2),
              Text([p.storeName ?? '', dist, if (!p.isOpen) 'band'].where((x) => x.isNotEmpty).join(' · '),
                  maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(color: Colors.black54, fontSize: 12)),
            ]),
          ),
        ]),
      ),
    );
  }
}

/// A shop or a service provider in a list.
class BusinessCard extends StatelessWidget {
  const BusinessCard({super.key, required this.b, required this.onTap, this.tint, this.margin = const EdgeInsets.only(bottom: 10)});
  final Business b;
  final VoidCallback onTap;
  final Color? tint;
  final EdgeInsetsGeometry margin;
  @override
  Widget build(BuildContext context) {
    final c = tint ?? hexColor(b.color);
    final facts = [
      if (b.distance.isNotEmpty) b.distance,
      if (b.rating > 0) '★ ${b.rating.toStringAsFixed(1)}',
      if (b.kind == BizKind.service && (b.visitFee ?? 0) > 0) tx('Visit ${rs(b.visitFee!)}', 'وزٹ ${rs(b.visitFee!)}'),
    ].join(' · ');
    return Card(
      margin: margin,
      child: InkWell(
        borderRadius: BorderRadius.circular(12),
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.all(12),
          child: Row(children: [
            TintIcon(icon: bizIcon(b.icon ?? (b.kind == BizKind.service ? 'home_repair' : null)), color: c),
            const SizedBox(width: 12),
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text(b.name, style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 15)),
                if (b.categoryNames.isNotEmpty)
                  Text(b.categoryNames.join(', '), maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(color: c, fontSize: 12.5)),
                if (facts.isNotEmpty) Text(facts, style: const TextStyle(color: Colors.black54, fontSize: 12.5)),
              ]),
            ),
            if (!b.isOpen)
              Chip(label: Text(tx('Closed', 'بند')), visualDensity: VisualDensity.compact)
            else
              const Icon(Icons.chevron_right),
          ]),
        ),
      ),
    );
  }
}

class EmptyNote extends StatelessWidget {
  const EmptyNote(this.text, {super.key, this.icon = Icons.search_off});
  final String text;
  final IconData icon;
  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.symmetric(vertical: 40, horizontal: 24),
        child: Column(children: [
          Icon(icon, size: 44, color: Colors.black26),
          const SizedBox(height: 10),
          Text(text, textAlign: TextAlign.center, style: const TextStyle(color: Colors.black54)),
        ]),
      );
}

class ErrorNote extends StatelessWidget {
  const ErrorNote(this.error, {super.key, required this.onRetry});
  final Object error;
  final VoidCallback onRetry;
  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.all(24),
        child: Column(children: [
          Text(friendlyError(error), textAlign: TextAlign.center),
          const SizedBox(height: 8),
          OutlinedButton(onPressed: onRetry, child: Text(tx('Try again', 'دوبارہ کوشش'))),
        ]),
      );
}
