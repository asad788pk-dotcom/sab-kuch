import 'package:flutter/material.dart';
import 'package:flutter_core/flutter_core.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../data/market.dart';
import '../data/market_providers.dart';
import '../../../app/responsive.dart';
import '../../../app/theme.dart';
import 'widgets.dart';

/// The search box at the top of Home.
class HomeSearchBar extends StatelessWidget {
  const HomeSearchBar({super.key});
  @override
  Widget build(BuildContext context) => Semantics(
        button: true,
        label: tx('Search', 'ڈھونڈیں'),
        child: InkWell(
          borderRadius: BorderRadius.circular(14),
          onTap: () => context.push('/search'),
          child: Container(
            height: 52,
            padding: const EdgeInsetsDirectional.only(start: 14, end: 6),
            decoration: BoxDecoration(
              color: Colors.white,
              borderRadius: BorderRadius.circular(16),
              boxShadow: const [BoxShadow(color: Color(0x22000000), blurRadius: 16, offset: Offset(0, 6))],
            ),
            child: Row(children: [
              Expanded(
                child: Text(tx('Items, shops, plumbers, electricians...', 'سامان، دکان، پلمبر، الیکٹریشن...'),
                    maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(color: Color(0xFF9A94A8), fontSize: 13.5)),
              ),
              Container(
                width: 40,
                height: 40,
                decoration: BoxDecoration(gradient: SkLook.heroGradient, borderRadius: BorderRadius.circular(12)),
                child: const Icon(Icons.search_rounded, color: Colors.white, size: 22),
              ),
            ]),
          ),
        ),
      );
}

/// "Sab kuch, ek jagah": every business type the admin switched on. Medicine comes first and opens the
/// existing pharmacy section; switched-off types do not show at all.
class HomeModules extends ConsumerWidget {
  const HomeModules({super.key, required this.onPharmacy});
  final VoidCallback onPharmacy;
  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final live = (ref.watch(bizTypesProvider).valueOrNull ?? const <BizType>[]).where((t) => t.live).toList();
    if (live.isEmpty) return const SizedBox.shrink();
    final wide = context.screenWidth >= 600;
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      SectionTitle(tx('Everything, in one place', 'سب کچھ، ایک جگہ'),
          big: wide, note: tx('Tap any box to see its categories, shops and items.', 'کوئی بھی ڈبہ دبائیں: اندر اس کی قسمیں، دکانیں اور سامان۔')),
      const SizedBox(height: 12),
      AutoGrid(
        tile: wide ? 170 : 110,
        aspect: wide ? .95 : .80,
        gap: wide ? 14 : 10,
        children: [
          CategoryBox(
            label: tx('Medicine', 'دوائی'),
            icon: Icons.local_pharmacy_outlined,
            color: SkColors.brand,
            subtitle: wide ? tx('Send prescription', 'نسخہ بھیجیں') : null,
            onTap: onPharmacy,
          ),
          for (final t in live)
            CategoryBox(
              label: t.name,
              icon: bizIcon(t.icon),
              color: t.tint,
              subtitle: wide ? (t.tagline ?? (t.categories.isEmpty ? null : tx('${t.categories.length} categories', '${t.categories.length} قسمیں'))) : null,
              badge: t.kind == BizKind.service ? 'GHAR' : null,
              onTap: () => context.push('/m/${t.slug}'),
            ),
        ],
      ),
    ]);
  }
}

/// Open service bookings, so a customer sees at a glance that the plumber is on the way.
class HomeOpenBookings extends ConsumerWidget {
  const HomeOpenBookings({super.key});
  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final open = (ref.watch(myBookingsProvider).valueOrNull ?? const <Booking>[]).where((b) => b.status.isOpen).toList();
    if (open.isEmpty) return const SizedBox.shrink();
    return Padding(
      padding: const EdgeInsets.only(top: 14),
      child: Column(children: [
        for (final b in open.take(3))
          Card(
            margin: const EdgeInsets.only(bottom: 8),
            child: ListTile(
              leading: TintIcon(icon: bizIcon(b.icon), color: hexColor(b.color), size: 40),
              title: Text(b.title, style: const TextStyle(fontWeight: FontWeight.w700)),
              subtitle: Text(b.status.label),
              trailing: const Icon(Icons.chevron_right),
              onTap: () async {
                await context.push('/booking/${b.id}');
                ref.invalidate(myBookingsProvider);
              },
            ),
          ),
      ]),
    );
  }
}
