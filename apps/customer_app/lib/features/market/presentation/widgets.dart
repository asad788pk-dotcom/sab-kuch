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

/// A shop or a service provider in a list.
class BusinessCard extends StatelessWidget {
  const BusinessCard({super.key, required this.b, required this.onTap, this.tint});
  final Business b;
  final VoidCallback onTap;
  final Color? tint;
  @override
  Widget build(BuildContext context) {
    final c = tint ?? hexColor(b.color);
    final facts = [
      if (b.distance.isNotEmpty) b.distance,
      if (b.rating > 0) '★ ${b.rating.toStringAsFixed(1)}',
      if (b.kind == BizKind.service && (b.visitFee ?? 0) > 0) 'Visit ${rs(b.visitFee!)}',
    ].join(' · ');
    return Card(
      margin: const EdgeInsets.only(bottom: 10),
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
              const Chip(label: Text('Band'), visualDensity: VisualDensity.compact)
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
          OutlinedButton(onPressed: onRetry, child: const Text('Dobara koshish')),
        ]),
      );
}
