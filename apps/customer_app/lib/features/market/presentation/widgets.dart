import 'package:flutter/material.dart';
import 'package:flutter_core/flutter_core.dart';

import '../../../app/theme.dart';
import '../data/market.dart';

/// A section heading with an optional grey note under it.
class SectionTitle extends StatelessWidget {
  const SectionTitle(this.text, {super.key, this.note, this.big = false});
  final String text;
  final String? note;
  final bool big;
  @override
  Widget build(BuildContext context) => Column(crossAxisAlignment: CrossAxisAlignment.start, mainAxisSize: MainAxisSize.min, children: [
        Row(children: [
          Container(width: 4, height: big ? 22 : 18, decoration: BoxDecoration(gradient: SkLook.heroGradient, borderRadius: BorderRadius.circular(4))),
          const SizedBox(width: 8),
          Flexible(
            child: Text(text, style: TextStyle(fontWeight: FontWeight.w700, fontSize: big ? 20 : 17, color: SkLook.ink, letterSpacing: -.2)),
          ),
        ]),
        if (note != null)
          Padding(
            padding: const EdgeInsetsDirectional.only(start: 12, top: 2),
            child: Text(note!, style: const TextStyle(color: SkLook.muted, fontSize: 12.5)),
          ),
      ]);
}

/// The coloured banner at the top of a business type or a shop: a strong gradient of its colour, white words,
/// and its icon in a white circle.
class GradientBanner extends StatelessWidget {
  const GradientBanner({super.key, required this.color, required this.icon, required this.title, this.lines = const [], this.highlight, this.pill});
  final Color color;
  final IconData icon;
  final String title;
  final List<String> lines;
  /// One stronger line (minimum order, visit fee ...).
  final String? highlight;
  /// A small label on top ("Closed now").
  final String? pill;
  @override
  Widget build(BuildContext context) => Container(
        clipBehavior: Clip.antiAlias,
        decoration: BoxDecoration(
          gradient: SkLook.strong(color),
          borderRadius: BorderRadius.circular(22),
          boxShadow: [BoxShadow(color: color.withValues(alpha: .30), blurRadius: 18, offset: const Offset(0, 8))],
        ),
        child: Stack(children: [
          PositionedDirectional(
            end: -30,
            top: -36,
            child: Container(width: 130, height: 130, decoration: BoxDecoration(shape: BoxShape.circle, color: Colors.white.withValues(alpha: .12))),
          ),
          PositionedDirectional(
            end: 50,
            bottom: -50,
            child: Container(width: 90, height: 90, decoration: BoxDecoration(shape: BoxShape.circle, color: Colors.white.withValues(alpha: .08))),
          ),
          Padding(
            padding: const EdgeInsets.all(18),
            child: Row(children: [
              Container(
                width: 60,
                height: 60,
                decoration: const BoxDecoration(color: Colors.white, shape: BoxShape.circle,
                    boxShadow: [BoxShadow(color: Color(0x33000000), blurRadius: 12, offset: Offset(0, 4))]),
                child: Icon(icon, color: color, size: 30),
              ),
              const SizedBox(width: 14),
              Expanded(
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  if (pill != null)
                    Container(
                      margin: const EdgeInsets.only(bottom: 4),
                      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
                      decoration: BoxDecoration(color: Colors.black.withValues(alpha: .25), borderRadius: BorderRadius.circular(10)),
                      child: Text(pill!, style: const TextStyle(color: Colors.white, fontSize: 11.5, fontWeight: FontWeight.w700)),
                    ),
                  Text(title, style: const TextStyle(color: Colors.white, fontSize: 19, fontWeight: FontWeight.w700, height: 1.2)),
                  for (final l in lines) Text(l, style: const TextStyle(color: Colors.white, fontSize: 13, height: 1.35)),
                  if (highlight != null)
                    Container(
                      margin: const EdgeInsets.only(top: 6),
                      padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 4),
                      decoration: BoxDecoration(color: Colors.white.withValues(alpha: .20), borderRadius: BorderRadius.circular(10)),
                      child: Text(highlight!, style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w600, fontSize: 12.5)),
                    ),
                ]),
              ),
            ]),
          ),
        ]),
      );
}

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
        decoration: BoxDecoration(gradient: SkLook.tint(color, from: .20, to: .08), borderRadius: BorderRadius.circular(size * .32)),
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
        child: DecoratedBox(
          decoration: SkLook.card(radius: 20),
          child: Material(
            color: Colors.transparent,
            borderRadius: BorderRadius.circular(20),
            clipBehavior: Clip.antiAlias,
            child: InkWell(
              onTap: onTap,
              hoverColor: color.withValues(alpha: .06),
              child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                Expanded(
                  child: Stack(fit: StackFit.expand, children: [
                    Container(
                      margin: const EdgeInsets.fromLTRB(7, 7, 7, 0),
                      decoration: BoxDecoration(gradient: SkLook.tint(color, from: .22, to: .07), borderRadius: BorderRadius.circular(15)),
                      child: imageUrl == null
                          ? LayoutBuilder(builder: (_, c) {
                              final d = (c.biggest.shortestSide * .66).clamp(34.0, 92.0);
                              return Center(
                                child: Container(
                                  width: d,
                                  height: d,
                                  decoration: BoxDecoration(
                                    color: Colors.white,
                                    shape: BoxShape.circle,
                                    boxShadow: [BoxShadow(color: color.withValues(alpha: .25), blurRadius: 12, offset: const Offset(0, 4))],
                                  ),
                                  child: Icon(icon, color: color, size: d * .54),
                                ),
                              );
                            })
                          : ClipRRect(
                              borderRadius: BorderRadius.circular(15),
                              child: Image.network(imageUrl!, fit: BoxFit.cover,
                                  errorBuilder: (_, __, ___) => Icon(icon, color: color, size: 40)),
                            ),
                    ),
                    if (badge != null)
                      PositionedDirectional(
                        end: 12,
                        top: 12,
                        child: Container(
                          padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                          decoration: BoxDecoration(color: color, borderRadius: BorderRadius.circular(8)),
                          child: Text(badge!, style: const TextStyle(color: Colors.white, fontSize: 9.5, fontWeight: FontWeight.w700)),
                        ),
                      ),
                  ]),
                ),
                Padding(
                  padding: const EdgeInsets.fromLTRB(6, 7, 6, 9),
                  child: Column(mainAxisSize: MainAxisSize.min, children: [
                    Text(label,
                        maxLines: 2,
                        textAlign: TextAlign.center,
                        overflow: TextOverflow.ellipsis,
                        style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w600, height: 1.2, color: SkLook.ink)),
                    if (subtitle != null)
                      Text(subtitle!,
                          maxLines: 1,
                          textAlign: TextAlign.center,
                          overflow: TextOverflow.ellipsis,
                          style: TextStyle(fontSize: 11, color: color, fontWeight: FontWeight.w600)),
                  ]),
                ),
              ]),
            ),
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
    return DecoratedBox(
      decoration: SkLook.card(radius: 20),
      child: Material(
        color: Colors.transparent,
        borderRadius: BorderRadius.circular(20),
        clipBehavior: Clip.antiAlias,
        child: InkWell(
          onTap: onTap,
          hoverColor: color.withValues(alpha: .05),
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Expanded(
              child: Stack(children: [
                Container(
                  width: double.infinity,
                  height: double.infinity,
                  margin: const EdgeInsets.all(7),
                  decoration: BoxDecoration(gradient: SkLook.tint(color, from: .16, to: .05), borderRadius: BorderRadius.circular(15)),
                  child: p.imageUrl == null
                      ? Icon(icon, color: color.withValues(alpha: .75), size: 46)
                      : ClipRRect(
                          borderRadius: BorderRadius.circular(15),
                          child: Image.network(p.imageUrl!, fit: BoxFit.cover, errorBuilder: (_, __, ___) => Icon(icon, color: color, size: 44)),
                        ),
                ),
                if (cut)
                  PositionedDirectional(
                    start: 14,
                    top: 14,
                    child: Container(
                      padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 2),
                      decoration: BoxDecoration(color: const Color(0xFF0F8A5F), borderRadius: BorderRadius.circular(8)),
                      child: Text('-${(100 - p.price! * 100 / p.listPrice!).round()}%',
                          style: const TextStyle(color: Colors.white, fontSize: 11, fontWeight: FontWeight.w700)),
                    ),
                  ),
                if (!p.isOpen)
                  PositionedDirectional(
                    end: 14,
                    top: 14,
                    child: Container(
                      padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 2),
                      decoration: BoxDecoration(color: Colors.black54, borderRadius: BorderRadius.circular(8)),
                      child: Text(tx('Closed', 'بند'), style: const TextStyle(color: Colors.white, fontSize: 11, fontWeight: FontWeight.w600)),
                    ),
                  ),
              ]),
            ),
            Padding(
              padding: const EdgeInsets.fromLTRB(11, 0, 11, 11),
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text(p.name, maxLines: 2, overflow: TextOverflow.ellipsis, style: const TextStyle(fontWeight: FontWeight.w600, fontSize: 13.5, height: 1.25)),
                const SizedBox(height: 4),
                if (p.price == null)
                  // Added by the shop without a rate: tapping opens the shop, where "Qeemat poochein" asks it.
                  Text(tx('Ask price', 'قیمت پوچھیں'), style: TextStyle(color: color, fontWeight: FontWeight.w700, fontSize: 14))
                else
                  Wrap(spacing: 6, crossAxisAlignment: WrapCrossAlignment.center, children: [
                    Text(rs(p.price!), style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 15, color: SkLook.brandDeep)),
                    if (cut)
                      Text(rs(p.listPrice!),
                          style: const TextStyle(color: Colors.black38, fontSize: 12, decoration: TextDecoration.lineThrough)),
                  ]),
                const SizedBox(height: 2),
                Row(children: [
                  const Icon(Icons.storefront_outlined, size: 13, color: SkLook.muted),
                  const SizedBox(width: 3),
                  Expanded(
                    child: Text([p.storeName ?? '', dist].where((x) => x.isNotEmpty).join(' · '),
                        maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(color: SkLook.muted, fontSize: 11.5)),
                  ),
                ]),
              ]),
            ),
          ]),
        ),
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
    return Container(
      margin: margin,
      decoration: SkLook.card(radius: 18),
      child: Material(
        color: Colors.transparent,
        child: InkWell(
        borderRadius: BorderRadius.circular(18),
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.all(12),
          child: Row(children: [
            TintIcon(icon: bizIcon(b.icon ?? (b.kind == BizKind.service ? 'home_repair' : null)), color: c, size: 52),
            const SizedBox(width: 12),
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text(b.name, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 14.5)),
                if (b.categoryNames.isNotEmpty)
                  Text(b.categoryNames.join(', '),
                      maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(color: c, fontSize: 12, fontWeight: FontWeight.w500)),
                if (facts.isNotEmpty)
                  Text(facts, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(color: SkLook.muted, fontSize: 12)),
              ]),
            ),
            if (!b.isOpen)
              Chip(label: Text(tx('Closed', 'بند')), visualDensity: VisualDensity.compact)
            else
              Container(
                width: 30,
                height: 30,
                decoration: BoxDecoration(color: c.withValues(alpha: .10), shape: BoxShape.circle),
                child: Icon(Icons.chevron_right_rounded, color: c, size: 20),
              ),
          ]),
        ),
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
          Container(
            width: 92,
            height: 92,
            decoration: BoxDecoration(gradient: SkLook.tint(SkLook.brand, from: .14, to: .04), shape: BoxShape.circle),
            child: Center(
              child: Container(
                width: 58,
                height: 58,
                decoration: const BoxDecoration(color: Colors.white, shape: BoxShape.circle, boxShadow: SkLook.cardShadow),
                child: Icon(icon, size: 28, color: SkLook.brand),
              ),
            ),
          ),
          const SizedBox(height: 14),
          Text(text, textAlign: TextAlign.center, style: const TextStyle(color: SkLook.muted, height: 1.4)),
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
