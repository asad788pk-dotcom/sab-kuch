import 'package:flutter/material.dart';
import 'package:flutter_core/flutter_core.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:latlong2/latlong.dart';

import '../../../app/providers.dart';
import '../../../app/responsive.dart';
import '../../../app/theme.dart';
import '../../addresses/domain/picked_address.dart';
import '../../market/data/market_providers.dart';
import '../../market/presentation/home_market.dart';
import '../../market/presentation/widgets.dart' show SectionTitle;
import '../../orders/presentation/my_orders_screen.dart' show myRecentRxProvider;
import '../../pharmacy_rx/domain/models.dart' show RxKind, RxStatus, RxSummary;

/// Home (Figma C1): search, every business type that is switched on, three ways to order medicine, a privacy note,
/// the customer's recent nuskhay.
class HomeScreen extends ConsumerWidget {
  const HomeScreen({super.key});

  static final _pharmacyKey = GlobalKey();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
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
    final side = pageInsets(w);
    final hello = me?.firstName.isNotEmpty == true ? tx('Hello, ${me!.firstName}', 'السلام علیکم، ${me.firstName}') : tx('Hello', 'السلام علیکم');
    Widget padded(Widget child) => Padding(padding: EdgeInsets.only(left: side.left, right: side.right), child: child);
    return Scaffold(
      body: RefreshIndicator(
        onRefresh: () async {
          ref.invalidate(myRecentRxProvider);
          ref.invalidate(bizTypesProvider);
          ref.invalidate(myBookingsProvider);
        },
        child: ListView(padding: EdgeInsets.only(top: wide ? 20 : 0, bottom: 28), children: [
          if (!wide) _PhoneHeader(where: where, hello: hello, side: side.left),
          padded(const HomeOpenBookings()),
          const SizedBox(height: 16),
          padded(const _HeroBanner()),
          const SizedBox(height: 22),
          padded(HomeModules(
            onPharmacy: () {
              final c = _pharmacyKey.currentContext;
              if (c != null) Scrollable.ensureVisible(c, duration: const Duration(milliseconds: 350), curve: Curves.easeOut);
            },
          )),
          const SizedBox(height: 24),
          padded(Column(key: _pharmacyKey, crossAxisAlignment: CrossAxisAlignment.start, children: [
            if (wide) Text(hello, style: const TextStyle(color: SkLook.muted)),
            SectionTitle(
              tx('Order medicine', 'دوائی منگوائیں'),
              note: tx('Three easy ways. A pharmacist checks every medicine personally.', 'تین آسان طریقے۔ فارماسسٹ ہر دوائی خود چیک کرتا ہے۔'),
            ),
            const SizedBox(height: 12),
            if (w >= 700) ...[
              // Laptop / tablet: the three ways side by side.
              AutoGrid(tile: 300, min: 1, max: 3, extentHeight: 118, children: [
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
              decoration: BoxDecoration(
                gradient: const LinearGradient(colors: [Color(0xFFEAF1FF), Color(0xFFF3F0FF)]),
                borderRadius: BorderRadius.circular(18),
              ),
              child: Row(children: [
                Container(
                  width: 38,
                  height: 38,
                  decoration: const BoxDecoration(color: Colors.white, shape: BoxShape.circle),
                  child: const Icon(Icons.verified_user_outlined, color: Color(0xFF2456C9), size: 20),
                ),
                const SizedBox(width: 12),
                Expanded(
                    child: Text(tx('Only verified pharmacies near you see your prescription. Your number stays hidden from them.', 'آپ کا نسخہ صرف قریب کی تصدیق شدہ فارمیسیاں دیکھتی ہیں۔ آپ کا نمبر ان سے چھپا رہتا ہے۔'),
                        style: const TextStyle(color: Color(0xFF2456C9), fontSize: 13, height: 1.35))),
              ]),
            ),
            if (recent.isNotEmpty) ...[
              const SizedBox(height: 22),
              SectionTitle(tx('My prescriptions', 'میرے نسخے')),
              const SizedBox(height: 10),
              Container(
                decoration: SkLook.card(),
                padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 6),
                child: Column(children: [
                  for (final (i, r) in recent.indexed) ...[
                    if (i > 0) const Divider(height: 1, indent: 62, endIndent: 12),
                    AttentionPulse(
                      active: r.status == RxStatus.quoted,
                      radius: 14,
                      child: InkWell(
                        borderRadius: BorderRadius.circular(14),
                        onTap: () async {
                          await context.push('/rx/${r.id}');
                          ref.invalidate(myRecentRxProvider);
                        },
                        child: Padding(
                          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 10),
                          child: Row(children: [
                            Container(
                              width: 40,
                              height: 40,
                              decoration: BoxDecoration(color: SkLook.brandSoft, borderRadius: BorderRadius.circular(12)),
                              child: const Icon(Icons.receipt_long_outlined, color: SkLook.brand, size: 21),
                            ),
                            const SizedBox(width: 12),
                            Expanded(
                              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                                Text('#${r.id.substring(0, 6).toUpperCase()}', style: const TextStyle(fontWeight: FontWeight.w600)),
                                Text(_when(r.createdAt), style: const TextStyle(color: SkLook.muted, fontSize: 12.5)),
                              ]),
                            ),
                            _StatusChip(r: r),
                          ]),
                        ),
                      ),
                    ),
                  ],
                ]),
              ),
            ],
          ])),
        ]),
      ),
      bottomNavigationBar: wide
          ? null
          : DecoratedBox(
              decoration: const BoxDecoration(boxShadow: [BoxShadow(color: Color(0x14241A3A), blurRadius: 16, offset: Offset(0, -4))]),
              child: NavigationBar(
                selectedIndex: 0,
                onDestinationSelected: (i) {
                  if (i == 1) context.push('/orders');
                  if (i == 2) context.push('/help');
                },
                destinations: [
                  NavigationDestination(icon: const Icon(Icons.home_outlined), selectedIcon: const Icon(Icons.home_rounded), label: tx('Home', 'ہوم')),
                  NavigationDestination(icon: const Icon(Icons.receipt_long_outlined), label: tx('Orders', 'آرڈر')),
                  NavigationDestination(icon: const Icon(Icons.support_agent_outlined), label: tx('Help', 'مدد')),
                ],
              ),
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
        child: DecoratedBox(
          decoration: SkLook.card(),
          child: Material(
            color: Colors.transparent,
            child: InkWell(
              borderRadius: BorderRadius.circular(SkLook.radius),
              onTap: () => context.push('/rx/new?kind=${kind.api}'),
              child: Padding(
                padding: const EdgeInsets.fromLTRB(14, 14, 10, 14),
                child: Row(children: [
                  Container(
                    width: 52,
                    height: 52,
                    decoration: BoxDecoration(
                      gradient: best ? SkLook.heroGradient : SkLook.tint(SkLook.brand, from: .16, to: .08),
                      borderRadius: BorderRadius.circular(16),
                    ),
                    child: Icon(icon, color: best ? Colors.white : SkLook.brand, size: 26),
                  ),
                  const SizedBox(width: 14),
                  Expanded(
                    child: Column(crossAxisAlignment: CrossAxisAlignment.start, mainAxisSize: MainAxisSize.min, children: [
                      Wrap(spacing: 8, runSpacing: 2, crossAxisAlignment: WrapCrossAlignment.center, children: [
                        Text(kind.label, style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 15.5)),
                        if (best)
                          Container(
                            padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
                            decoration: BoxDecoration(color: SkLook.brandSoft, borderRadius: BorderRadius.circular(20)),
                            child: Row(mainAxisSize: MainAxisSize.min, children: [
                              const Icon(Icons.star_rounded, size: 13, color: SkLook.brandDeep),
                              const SizedBox(width: 3),
                              Text(tx('Best', 'بہترین'),
                                  style: const TextStyle(color: SkLook.brandDeep, fontSize: 11.5, fontWeight: FontWeight.w700)),
                            ]),
                          ),
                      ]),
                      const SizedBox(height: 3),
                      Text(subtitle, style: const TextStyle(color: SkLook.muted, fontSize: 12.5, height: 1.3)),
                    ]),
                  ),
                  const Icon(Icons.chevron_right_rounded, color: Color(0xFFB9B3C6)),
                ]),
              ),
            ),
          ),
        ),
      );
}

/// Phone home: the orange header with the logo, delivery area, cart, orders, a greeting and the search box.
class _PhoneHeader extends StatelessWidget {
  const _PhoneHeader({required this.where, required this.hello, required this.side});
  final String where;
  final String hello;
  final double side;

  @override
  Widget build(BuildContext context) {
    final top = MediaQuery.paddingOf(context).top;
    Widget round(IconData icon, String tip, VoidCallback onTap) => Padding(
          padding: const EdgeInsetsDirectional.only(start: 6),
          child: Material(
            color: Colors.white.withValues(alpha: .18),
            shape: const CircleBorder(),
            child: IconButton(
              tooltip: tip,
              visualDensity: VisualDensity.compact,
              icon: Icon(icon, color: Colors.white, size: 22),
              onPressed: onTap,
            ),
          ),
        );
    return Container(
      decoration: const BoxDecoration(
        gradient: SkLook.heroGradient,
        borderRadius: BorderRadius.vertical(bottom: Radius.circular(30)),
      ),
      padding: EdgeInsets.fromLTRB(side, top + 12, side, 20),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Row(children: [
          Container(
            width: 40,
            height: 40,
            decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(12)),
            child: const Icon(Icons.medical_services_rounded, color: SkLook.brand, size: 22),
          ),
          const SizedBox(width: 10),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              const Text('SAB KUCH',
                  style: TextStyle(color: Colors.white, fontSize: 18, fontWeight: FontWeight.w800, letterSpacing: .6, height: 1.1)),
              Row(children: [
                const Icon(Icons.place_rounded, size: 14, color: Colors.white70),
                const SizedBox(width: 3),
                Expanded(
                  child: Text(where,
                      maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(color: Colors.white, fontSize: 12.5)),
                ),
              ]),
            ]),
          ),
          const LangButton(compact: true, color: Colors.white),
          round(Icons.shopping_bag_outlined, tx('My cart', 'میری کارٹ'), () => context.push('/cart')),
          round(Icons.notifications_none_rounded, tx('My orders', 'میرے آرڈر'), () => context.push('/orders')),
        ]),
        const SizedBox(height: 18),
        Text(hello, style: const TextStyle(color: Colors.white70, fontSize: 14)),
        Text(tx('What do you need today?', 'آج کیا منگوانا ہے؟'),
            style: const TextStyle(color: Colors.white, fontSize: 22, fontWeight: FontWeight.w700, height: 1.25)),
        const SizedBox(height: 14),
        const HomeSearchBar(),
      ]),
    );
  }
}

/// The big banner under the header: the fastest way to order medicine.
class _HeroBanner extends StatelessWidget {
  const _HeroBanner();
  @override
  Widget build(BuildContext context) {
    final wide = context.screenWidth >= 700;
    final art = wide ? 120.0 : (context.screenWidth < 380 ? 64.0 : 84.0);
    return Semantics(
      button: true,
      label: tx('Send a prescription photo', 'نسخے کی تصویر بھیجیں'),
      child: Container(
        clipBehavior: Clip.antiAlias,
        decoration: BoxDecoration(
          gradient: SkLook.nightGradient,
          borderRadius: BorderRadius.circular(24),
          boxShadow: const [BoxShadow(color: Color(0x33241A3A), blurRadius: 20, offset: Offset(0, 8))],
        ),
        child: Material(
          color: Colors.transparent,
          child: InkWell(
            onTap: () => context.push('/rx/new?kind=prescription'),
            child: Stack(children: [
              // Soft orange circles behind the art.
              PositionedDirectional(
                end: -40,
                top: -40,
                child: Container(width: 170, height: 170, decoration: BoxDecoration(shape: BoxShape.circle, color: SkLook.brand.withValues(alpha: .35))),
              ),
              PositionedDirectional(
                end: 40,
                bottom: -60,
                child: Container(width: 120, height: 120, decoration: BoxDecoration(shape: BoxShape.circle, color: Colors.white.withValues(alpha: .07))),
              ),
              Padding(
                padding: EdgeInsets.all(wide ? 26 : 18),
                child: Row(children: [
                  Expanded(
                    child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                      Container(
                        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 3),
                        decoration: BoxDecoration(color: Colors.white.withValues(alpha: .14), borderRadius: BorderRadius.circular(20)),
                        child: Text(tx('Pharmacy · Multan', 'فارمیسی · ملتان'),
                            style: const TextStyle(color: Colors.white, fontSize: 11.5, fontWeight: FontWeight.w600)),
                      ),
                      const SizedBox(height: 10),
                      Text(tx('Medicine at your door', 'دوائی آپ کے دروازے پر'),
                          style: TextStyle(color: Colors.white, fontSize: wide ? 26 : 20, fontWeight: FontWeight.w700, height: 1.2)),
                      const SizedBox(height: 4),
                      Text(tx('Send a photo of the prescription. Nearby pharmacies send the price, you pay cash at home.', 'نسخے کی تصویر بھیجیں۔ قریب کی فارمیسیاں قیمت بھیجیں گی، ادائیگی گھر پر کیش۔'),
                          style: const TextStyle(color: Colors.white70, fontSize: 12.5, height: 1.35)),
                      const SizedBox(height: 14),
                      Container(
                        padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 9),
                        decoration: BoxDecoration(gradient: SkLook.heroGradient, borderRadius: BorderRadius.circular(14)),
                        child: Row(mainAxisSize: MainAxisSize.min, children: [
                          const Icon(Icons.photo_camera_rounded, color: Colors.white, size: 18),
                          const SizedBox(width: 8),
                          Flexible(
                            child: Text(tx('Send prescription', 'نسخہ بھیجیں'),
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w700, fontSize: 14)),
                          ),
                        ]),
                      ),
                    ]),
                  ),
                  const SizedBox(width: 12),
                  Container(
                    width: art,
                    height: art,
                    decoration: BoxDecoration(
                      color: Colors.white,
                      borderRadius: BorderRadius.circular(art * .28),
                      boxShadow: const [BoxShadow(color: Color(0x40000000), blurRadius: 18, offset: Offset(0, 8))],
                    ),
                    child: Icon(Icons.medical_services_rounded, color: SkLook.brand, size: art * .52),
                  ),
                ]),
              ),
            ]),
          ),
        ),
      ),
    );
  }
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
