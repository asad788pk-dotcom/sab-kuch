import 'package:flutter/material.dart';
import 'package:flutter_core/flutter_core.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:latlong2/latlong.dart';

import '../../../app/providers.dart';
import '../../../app/responsive.dart';
import '../../addresses/domain/picked_address.dart';
import '../../market/data/market_providers.dart';
import '../../market/presentation/home_market.dart';
import '../../orders/presentation/my_orders_screen.dart' show myRecentRxProvider;
import '../../pharmacy_rx/domain/models.dart' show RxKind, RxStatus, RxSummary;

/// Home (Figma C1): search, every business type that is switched on, three ways to order medicine, a privacy note,
/// the customer's recent nuskhay.
class HomeScreen extends ConsumerWidget {
  const HomeScreen({super.key});

  static final _pharmacyKey = GlobalKey();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final t = Theme.of(context).textTheme;
    final recent = ref.watch(myRecentRxProvider).valueOrNull ?? const <RxSummary>[];
    final me = ref.watch(meProvider).valueOrNull;
    // The saved home address is the delivery address until the customer picks another on the map.
    final home = me?.defaultAddress;
    if (home != null && ref.read(deliveryAddressProvider) == null) {
      Future.microtask(() =>
          ref.read(deliveryAddressProvider.notifier).state ??= PickedAddress(point: LatLng(home.lat, home.lng), text: home.text));
    }
    final where = ref.watch(deliveryAddressProvider)?.text ?? home?.text ?? tx('Multan', 'ملتان');
    final ways = [
      (RxKind.prescription, Icons.photo_camera_outlined, tx("Doctor's prescription: fastest and safest", 'ڈاکٹر کا لکھا نسخہ: سب سے تیز اور محفوظ'), true),
      (RxKind.medicineList, Icons.description_outlined, tx('Write names and quantities, the pharmacy will tell the price', 'نام اور تعداد لکھیں، فارمیسی قیمت بتائے گی'), false),
      (RxKind.medicinePhoto, Icons.inventory_2_outlined, tx('Show the old medicine pack and order the same', 'پرانی دوائی کا پیک دکھا کر وہی منگوائیں'), false),
    ];
    final w = context.screenWidth;
    final wide = context.isWide; // laptop: the top bar has the logo, address, search and menu
    return Scaffold(
      body: SafeArea(
        child: RefreshIndicator(
          onRefresh: () async {
            ref.invalidate(myRecentRxProvider);
            ref.invalidate(bizTypesProvider);
            ref.invalidate(myBookingsProvider);
          },
          child: ListView(padding: pageInsets(w, top: wide ? 20 : 12), children: [
            if (!wide) ...[
            Row(children: [
              Expanded(
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text('SAB KUCH', style: t.titleLarge!.copyWith(color: SkColors.brand, fontWeight: FontWeight.w900)),
                  const SizedBox(height: 2),
                  Row(children: [
                    const Icon(Icons.place_outlined, size: 16, color: Colors.black54),
                    const SizedBox(width: 4),
                    Expanded(
                        child: Text(where,
                            maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(color: Colors.black54, fontSize: 13))),
                  ]),
                ]),
              ),
              const LangButton(compact: true),
              IconButton(
                tooltip: tx('My cart', 'میری کارٹ'),
                icon: const Icon(Icons.shopping_cart_outlined, size: 26),
                onPressed: () => context.push('/cart'),
              ),
              IconButton(
                tooltip: tx('My orders', 'میرے آرڈر'),
                icon: const Icon(Icons.notifications_none_rounded, size: 28),
                onPressed: () => context.push('/orders'),
              ),
            ]),
            const SizedBox(height: 12),
            const HomeSearchBar(),
            ],
            const HomeOpenBookings(),
            const SizedBox(height: 16),
            HomeModules(
              onPharmacy: () {
                final c = _pharmacyKey.currentContext;
                if (c != null) Scrollable.ensureVisible(c, duration: const Duration(milliseconds: 350), curve: Curves.easeOut);
              },
            ),
            const SizedBox(height: 14),
            Text(key: _pharmacyKey, me?.firstName.isNotEmpty == true ? tx('Hello, ${me!.firstName}', 'السلام علیکم، ${me.firstName}') : tx('Hello', 'السلام علیکم'),
                style: const TextStyle(color: Colors.black54)),
            Text(tx('Order medicine', 'دوائی منگوائیں'), style: t.headlineSmall!.copyWith(fontWeight: FontWeight.w900)),
            const SizedBox(height: 6),
            Text(tx('Three easy ways. A pharmacist checks every medicine personally.', 'تین آسان طریقے۔ فارماسسٹ ہر دوائی خود چیک کرتا ہے۔'), style: TextStyle(color: Colors.black87)),
            const SizedBox(height: 14),
            if (w >= 700) ...[
              // Laptop / tablet: the three ways side by side.
              AutoGrid(tile: 300, min: 1, max: 3, extentHeight: 112, children: [
                for (final (kind, icon, sub, best) in ways) _WayCard(kind: kind, icon: icon, subtitle: sub, best: best),
              ]),
              const SizedBox(height: 12),
            ] else
              for (final (kind, icon, sub, best) in ways)
                Padding(
                  padding: const EdgeInsets.only(bottom: 12),
                  child: _WayCard(kind: kind, icon: icon, subtitle: sub, best: best),
                ),
            Container(
              padding: const EdgeInsets.all(14),
              decoration: BoxDecoration(color: const Color(0xFFE8EFFC), borderRadius: BorderRadius.circular(14)),
              child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Icon(Icons.lock_outline, color: Color(0xFF2456C9), size: 20),
                SizedBox(width: 10),
                Expanded(
                    child: Text(tx('Only verified pharmacies near you see your prescription. Your number stays hidden from them.', 'آپ کا نسخہ صرف قریب کی تصدیق شدہ فارمیسیاں دیکھتی ہیں۔ آپ کا نمبر ان سے چھپا رہتا ہے۔'),
                        style: TextStyle(color: Color(0xFF2456C9)))),
              ]),
            ),
            if (recent.isNotEmpty) ...[
              const SizedBox(height: 14),
              Card(
                margin: EdgeInsets.zero,
                child: Padding(
                  padding: const EdgeInsets.fromLTRB(16, 14, 16, 6),
                  child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Text(tx('My prescriptions', 'میرے نسخے'), style: TextStyle(fontWeight: FontWeight.w800, fontSize: 16)),
                    const SizedBox(height: 4),
                    for (final r in recent)
                      AttentionPulse(
                        active: r.status == RxStatus.quoted,
                        radius: 10,
                        child: InkWell(
                          onTap: () async {
                            await context.push('/rx/${r.id}');
                            ref.invalidate(myRecentRxProvider);
                          },
                          child: Padding(
                            padding: const EdgeInsets.symmetric(vertical: 10),
                            child: Row(children: [
                              Expanded(
                                child: Text('#${r.id.substring(0, 6).toUpperCase()} · ${_when(r.createdAt)}',
                                    style: const TextStyle(fontWeight: FontWeight.w600)),
                              ),
                              _StatusChip(r: r),
                            ]),
                          ),
                        ),
                      ),
                  ]),
                ),
              ),
            ],
          ]),
        ),
      ),
      bottomNavigationBar: wide ? null : NavigationBar(
        selectedIndex: 0,
        onDestinationSelected: (i) {
          if (i == 1) context.push('/orders');
          if (i == 2) context.push('/help');
        },
        destinations: [
          NavigationDestination(icon: Icon(Icons.home_outlined), selectedIcon: Icon(Icons.home), label: tx('Home', 'ہوم')),
          NavigationDestination(icon: Icon(Icons.inventory_2_outlined), label: tx('Orders', 'آرڈر')),
          NavigationDestination(icon: Icon(Icons.chat_bubble_outline), label: tx('Help', 'مدد')),
        ],
      ),
    );
  }

  static String _when(DateTime? d) {
    if (d == null) return '';
    final now = DateTime.now();
    final days = DateTime(now.year, now.month, now.day).difference(DateTime(d.year, d.month, d.day)).inDays;
    if (days == 0) return tx("Today ${d.hour.toString().padLeft(2, '0')}:${d.minute.toString().padLeft(2, '0')}", "آج ${d.hour.toString().padLeft(2, '0')}:${d.minute.toString().padLeft(2, '0')}");
    if (days == 1) return tx('Yesterday', 'کل');
    final m = isUrdu
        ? const ['جنوری', 'فروری', 'مارچ', 'اپریل', 'مئی', 'جون', 'جولائی', 'اگست', 'ستمبر', 'اکتوبر', 'نومبر', 'دسمبر']
        : const ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    return '${d.day} ${m[d.month - 1]}';
  }
}

/// One way to order (photo / typed list / pack photo), as a big tappable card.
class _WayCard extends StatelessWidget {
  const _WayCard({required this.kind, required this.icon, required this.subtitle, required this.best});
  final RxKind kind;
  final IconData icon;
  final String subtitle;
  final bool best;

  @override
  Widget build(BuildContext context) => Semantics(
        button: true,
        label: kind.label,
        excludeSemantics: true,
        child: Material(
          color: Colors.white,
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16), side: const BorderSide(color: SkColors.line)),
          child: InkWell(
            borderRadius: BorderRadius.circular(16),
            onTap: () => context.push('/rx/new?kind=${kind.api}'),
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: Row(children: [
                Container(
                  width: 48,
                  height: 48,
                  decoration: const BoxDecoration(color: Color(0xFFFFEDE8), shape: BoxShape.circle),
                  child: Icon(icon, color: SkColors.brand),
                ),
                const SizedBox(width: 14),
                Expanded(
                  child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Wrap(spacing: 8, crossAxisAlignment: WrapCrossAlignment.center, children: [
                      Text(kind.label, style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 16)),
                      if (best)
                        Container(
                          padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
                          decoration: BoxDecoration(color: const Color(0xFFFFEDE8), borderRadius: BorderRadius.circular(20)),
                          child: Text(tx('● Best', '● بہترین'), style: TextStyle(color: SkColors.brand, fontSize: 12, fontWeight: FontWeight.w700)),
                        ),
                    ]),
                    const SizedBox(height: 4),
                    Text(subtitle, style: const TextStyle(color: Colors.black54, fontSize: 13)),
                  ]),
                ),
              ]),
            ),
          ),
        ),
      );
}

class _StatusChip extends StatelessWidget {
  const _StatusChip({required this.r});
  final RxSummary r;
  @override
  Widget build(BuildContext context) {
    final (text, fg, bg) = switch (r.status) {
      RxStatus.quoted => (tx('Price received', 'قیمت آ گئی'), SkColors.ok, SkColors.okBg),
      RxStatus.accepted => (tx('Order placed', 'آرڈر بن گیا'), SkColors.ok, SkColors.okBg),
      RxStatus.expired || RxStatus.cancelled => (tx('Order again', 'دوبارہ منگوائیں'), SkColors.brand, const Color(0xFFFFEDE8)),
      _ => (tx('Waiting', 'انتظار'), SkColors.warn, const Color(0xFFFFF4DC)),
    };
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
      decoration: BoxDecoration(color: bg, borderRadius: BorderRadius.circular(20)),
      child: Text('● $text', style: TextStyle(color: fg, fontSize: 12, fontWeight: FontWeight.w700)),
    );
  }
}
