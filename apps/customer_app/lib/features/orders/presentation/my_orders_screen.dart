import 'package:flutter/material.dart';
import 'package:flutter_core/flutter_core.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../app/providers.dart';
import '../../market/data/market.dart' show bizIcon, hexColor;
import '../../market/data/market_providers.dart';
import '../../pharmacy_rx/domain/models.dart' show rupees, RxSummary, RxStatus;
import '../domain/order.dart';
import '../../market/presentation/widgets.dart' show EmptyNote;

final myOrdersProvider = FutureProvider.autoDispose<List<OrderSummary>>(
    (ref) => ref.watch(ordersRepositoryProvider).mine());

/// Nuskhay still waiting for (or showing) pharmacy prices: easy to reopen after closing the app.
final myOpenRxProvider =
    FutureProvider.autoDispose<List<RxSummary>>((ref) async {
  final all = await ref.watch(rxRepositoryProvider).mine();
  return all.where((r) => !r.status.isFinal).toList();
});

/// The last few nuskhay of any status, for the home screen list.
final myRecentRxProvider = FutureProvider.autoDispose<List<RxSummary>>((ref) async {
  final all = await ref.watch(rxRepositoryProvider).mine();
  return all.take(4).toList();
});

class MyOrdersScreen extends ConsumerWidget {
  const MyOrdersScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final orders = ref.watch(myOrdersProvider);
    final openRx =
        ref.watch(myOpenRxProvider).valueOrNull ?? const <RxSummary>[];
    final rxCards = [
      if (openRx.isNotEmpty)
        Padding(
            padding: EdgeInsets.fromLTRB(4, 8, 4, 4),
            child: Text(tx('My prescriptions', 'میرے نسخے'),
                style: TextStyle(fontWeight: FontWeight.w800, fontSize: 16))),
      for (final r in openRx)
        Card(
          color: r.status == RxStatus.quoted ? SkColors.okBg : null,
          child: ListTile(
            onTap: () => context.push('/rx/${r.id}'),
            leading: const Icon(Icons.description_outlined),
            title: Text(r.label,
                style: const TextStyle(fontWeight: FontWeight.w700)),
            subtitle:
                Text(r.address, maxLines: 1, overflow: TextOverflow.ellipsis),
            trailing: r.lowestTotal != null
                ? Text(rupees(r.lowestTotal!),
                    style: const TextStyle(fontWeight: FontWeight.w700))
                : const Icon(Icons.chevron_right),
          ),
        ),
      if (openRx.isNotEmpty)
        Padding(
            padding: EdgeInsets.fromLTRB(4, 12, 4, 4),
            child: Text(tx('Orders', 'آرڈر'),
                style: TextStyle(fontWeight: FontWeight.w800, fontSize: 16))),
    ];
    final bookings = ref.watch(myBookingsProvider).valueOrNull ?? const [];
    final bookingCards = [
      if (bookings.isNotEmpty)
        Padding(
            padding: EdgeInsets.fromLTRB(4, 8, 4, 4),
            child: Text(tx('Service bookings', 'سروس بکنگز'),
                style: TextStyle(fontWeight: FontWeight.w800, fontSize: 16))),
      for (final b in bookings.take(10))
        Card(
          child: ListTile(
            onTap: () async {
              await context.push('/booking/${b.id}');
              ref.invalidate(myBookingsProvider);
            },
            leading: Icon(bizIcon(b.icon), color: hexColor(b.color)),
            title: Text('#${b.number} · ${b.title}',
                style: const TextStyle(fontWeight: FontWeight.w700)),
            subtitle: Text(b.status.label,
                style: TextStyle(
                    color: b.status.isOpen ? SkColors.brand : Colors.black54)),
            trailing: const Icon(Icons.chevron_right),
          ),
        ),
      if (bookings.isNotEmpty && openRx.isEmpty)
        Padding(
            padding: EdgeInsets.fromLTRB(4, 12, 4, 4),
            child: Text(tx('Orders', 'آرڈر'),
                style: TextStyle(fontWeight: FontWeight.w800, fontSize: 16))),
    ];
    return Scaffold(
      appBar: AppBar(title: Text(tx('My orders', 'میرے آرڈر'))),
      body: RefreshIndicator(
        onRefresh: () {
          ref.invalidate(myOpenRxProvider);
          ref.invalidate(myBookingsProvider);
          return ref.refresh(myOrdersProvider.future);
        },
        child: orders.when(
          loading: () => const Center(child: CircularProgressIndicator()),
          error: (e, _) => ListView(children: [
            Padding(
                padding: const EdgeInsets.all(24),
                child: Text(friendlyError(e)))
          ]),
          data: (list) => list.isEmpty
              ? ListView(
                  padding: const EdgeInsets.fromLTRB(16, 0, 16, 24),
                  children: [
                      ...bookingCards,
                      ...rxCards,
                      EmptyNote(tx('No orders yet.', 'ابھی تک کوئی آرڈر نہیں۔'), icon: Icons.receipt_long_outlined)
                    ])
              : ListView(
                  padding: const EdgeInsets.fromLTRB(16, 0, 16, 24),
                  children: [
                      ...bookingCards,
                      ...rxCards,
                      for (final o in list)
                        AttentionPulse(
                            active: o.changePending,
                            radius: 12,
                            child: Card(
                              child: ListTile(
                                contentPadding: const EdgeInsets.fromLTRB(12, 6, 14, 6),
                                leading: Container(
                                  width: 44,
                                  height: 44,
                                  decoration: BoxDecoration(
                                    color: o.status.isClosed ? const Color(0xFFF1EEF6) : SkColors.brand.withValues(alpha: .12),
                                    borderRadius: BorderRadius.circular(14),
                                  ),
                                  child: Icon(o.status.isClosed ? Icons.check_circle_outline_rounded : Icons.delivery_dining_rounded,
                                      color: o.status.isClosed ? Colors.black45 : SkColors.brand),
                                ),
                                onTap: () => context.push(o.groupId != null && o.groupShops > 1 ? '/group/${o.groupId}' : '/order/${o.id}'),
                                title: Text('#${o.number} · ${o.storeName}',
                                    style: const TextStyle(
                                        fontWeight: FontWeight.w700)),
                                subtitle: Text(
                                    [
                                      o.changePending
                                          ? tx('Bill changed: your approval is needed', 'بل میں تبدیلی: منظوری چاہیے')
                                          : o.status.label,
                                      if (o.groupNumber != null && o.groupShops > 1)
                                        tx('Order ${o.groupNumber} (${o.groupShops} shops)', 'آرڈر ${o.groupNumber} (${o.groupShops} دکانیں)'),
                                    ].join('\n'),
                                    style: TextStyle(
                                        color: o.status.isClosed
                                            ? Colors.black54
                                            : SkColors.brand)),
                                trailing: Text(rupees(o.total),
                                    style: const TextStyle(
                                        fontWeight: FontWeight.w800, fontSize: 15, color: SkColors.plum)),
                              ),
                            )),
                    ]),
        ),
      ),
    );
  }
}
