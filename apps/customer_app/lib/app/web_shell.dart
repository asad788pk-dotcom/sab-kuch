import 'package:flutter/material.dart';
import 'package:flutter_core/flutter_core.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../features/addresses/domain/picked_address.dart';
import '../features/market/data/market.dart';
import '../features/market/data/market_providers.dart';
import 'providers.dart';
import 'responsive.dart';
import 'theme.dart';

/// On a laptop or desktop every page gets one top bar, like a big online store: logo, delivery address, a wide
/// search box, orders / help / profile, and a strip with every business type. It stays put while the pages under it
/// change, so moving around feels instant. On a phone or tablet nothing is added (the pages keep their own bars).
class WebShell extends StatelessWidget {
  const WebShell({super.key, required this.child, required this.location});
  final Widget child;
  final String location;
  @override
  Widget build(BuildContext context) {
    if (!context.isWide) return child;
    return Column(children: [
      _TopBar(location: location),
      _TypeStrip(location: location),
      Expanded(child: child),
    ]);
  }
}

class _TopBar extends ConsumerWidget {
  const _TopBar({required this.location});
  final String location;
  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final me = ref.watch(meProvider).valueOrNull;
    final where = ref.watch(deliveryAddressProvider)?.text ?? me?.defaultAddress?.text ?? tx('Multan', 'ملتان');
    final w = context.screenWidth;
    return DecoratedBox(
      decoration: const BoxDecoration(gradient: SkLook.nightGradient),
      child: Material(
      color: Colors.transparent,
      child: SafeArea(
        bottom: false,
        child: Padding(
          padding: EdgeInsets.symmetric(horizontal: pagePadding(w), vertical: 10),
          child: Row(children: [
            InkWell(
              borderRadius: BorderRadius.circular(8),
              onTap: () => context.go('/'),
              child: Padding(
                padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 4),
                child: Row(mainAxisSize: MainAxisSize.min, children: [
                  Container(
                    width: 36,
                    height: 36,
                    decoration: BoxDecoration(gradient: SkLook.heroGradient, borderRadius: BorderRadius.circular(11)),
                    child: const Icon(Icons.medical_services_rounded, color: Colors.white, size: 20),
                  ),
                  const SizedBox(width: 10),
                  const Text('SAB KUCH', style: TextStyle(color: Colors.white, fontSize: 22, fontWeight: FontWeight.w800, letterSpacing: .8)),
                ]),
              ),
            ),
            const SizedBox(width: 18),
            if (w >= 1100)
              ConstrainedBox(
                constraints: const BoxConstraints(maxWidth: 220),
                child: InkWell(
                  borderRadius: BorderRadius.circular(8),
                  onTap: () async {
                    final picked = await context.push<PickedAddress>('/address', extra: ref.read(deliveryAddressProvider));
                    if (picked != null) ref.read(deliveryAddressProvider.notifier).state = picked;
                  },
                  child: Padding(
                    padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 4),
                    child: Column(crossAxisAlignment: CrossAxisAlignment.start, mainAxisSize: MainAxisSize.min, children: [
                      Text(tx('Deliver here', 'ڈیلیوری یہاں'), style: TextStyle(color: Colors.white60, fontSize: 12)),
                      Row(mainAxisSize: MainAxisSize.min, children: [
                        const Icon(Icons.place_outlined, color: Colors.white, size: 16),
                        const SizedBox(width: 3),
                        Flexible(
                          child: Text(where,
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w700, fontSize: 14)),
                        ),
                      ]),
                    ]),
                  ),
                ),
              ),
            const SizedBox(width: 14),
            Expanded(
              child: Semantics(
                button: true,
                label: tx('Search', 'ڈھونڈیں'),
                child: InkWell(
                  borderRadius: BorderRadius.circular(12),
                  onTap: location.startsWith('/search') ? null : () => context.push('/search'),
                  child: Container(
                    height: 46,
                    decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(14)),
                    child: Row(children: [
                      const SizedBox(width: 14),
                      Expanded(
                        child: Text(tx('Search items, shops, plumbers, electricians... everything', 'سامان، دکان، پلمبر، الیکٹریشن... سب کچھ ڈھونڈیں'),
                            maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(color: Colors.black45)),
                      ),
                      Container(
                        width: 54,
                        height: 46,
                        decoration: const BoxDecoration(
                          gradient: SkLook.heroGradient,
                          borderRadius: BorderRadiusDirectional.horizontal(end: Radius.circular(14)),
                        ),
                        child: const Icon(Icons.search, color: Colors.white),
                      ),
                    ]),
                  ),
                ),
              ),
            ),
            const SizedBox(width: 14),
            const LangButton(color: Colors.white),
            _TopButton(icon: Icons.shopping_cart_outlined, label: tx('Cart', 'کارٹ'), onTap: () => context.push('/cart')),
            _TopButton(icon: Icons.inventory_2_outlined, label: tx('My orders', 'میرے آرڈر'), onTap: () => context.push('/orders')),
            _TopButton(icon: Icons.chat_bubble_outline, label: tx('Help', 'مدد'), onTap: () => context.push('/help')),
            _TopButton(
              icon: Icons.person_outline,
              label: me?.firstName.isNotEmpty == true ? me!.firstName : tx('Profile', 'پروفائل'),
              onTap: () => context.push('/profile'),
            ),
          ]),
        ),
      ),
      ),
    );
  }
}

class _TopButton extends StatelessWidget {
  const _TopButton({required this.icon, required this.label, required this.onTap});
  final IconData icon;
  final String label;
  final VoidCallback onTap;
  @override
  Widget build(BuildContext context) => TextButton.icon(
        onPressed: onTap,
        style: TextButton.styleFrom(foregroundColor: Colors.white, padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 14)),
        icon: Icon(icon, size: 20),
        label: Text(label, style: const TextStyle(fontWeight: FontWeight.w700)),
      );
}

/// Every business type the admin switched on, as one row of links under the top bar.
class _TypeStrip extends ConsumerWidget {
  const _TypeStrip({required this.location});
  final String location;
  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final live = (ref.watch(bizTypesProvider).valueOrNull ?? const <BizType>[]).where((t) => t.live).toList();
    final w = context.screenWidth;
    Widget link(String label, IconData icon, bool on, VoidCallback tap) => Padding(
          padding: const EdgeInsets.only(right: 4),
          child: TextButton.icon(
            onPressed: tap,
            style: TextButton.styleFrom(
              foregroundColor: on ? SkLook.brandDeep : SkLook.ink,
              backgroundColor: on ? SkLook.brandSoft : null,
              padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
            ),
            icon: Icon(icon, size: 18),
            label: Text(label, style: const TextStyle(fontWeight: FontWeight.w600)),
          ),
        );
    return Material(
      color: Colors.white,
      elevation: 1,
      shadowColor: const Color(0x22241A3A),
      child: SizedBox(
        height: 50,
        child: ListView(
          scrollDirection: Axis.horizontal,
          padding: EdgeInsets.symmetric(horizontal: pagePadding(w), vertical: 4),
          children: [
            link(tx('All categories', 'سب قسمیں'), Icons.apps, location == '/', () => context.go('/')),
            link(tx('Medicine', 'دوائی'), Icons.local_pharmacy_outlined, location.startsWith('/rx'), () => context.push('/rx/new?kind=prescription')),
            for (final t in live) link(t.name, bizIcon(t.icon), location.startsWith('/m/${t.slug}'), () => context.push('/m/${t.slug}')),
          ],
        ),
      ),
    );
  }
}
