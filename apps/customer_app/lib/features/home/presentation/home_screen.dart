import 'package:flutter/material.dart';
import 'package:flutter_core/flutter_core.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../app/providers.dart';
import '../../orders/presentation/my_orders_screen.dart' show myOpenRxProvider;
import 'package:latlong2/latlong.dart';

import '../../addresses/domain/picked_address.dart';
import '../../pharmacy_rx/domain/models.dart' show RxKind, RxStatus;

class HomeScreen extends ConsumerWidget {
  const HomeScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final t = Theme.of(context).textTheme;
    final phone = ref.watch(sessionProvider)?.phone ?? '';
    final openRx = ref.watch(myOpenRxProvider).valueOrNull ?? const [];
    final me = ref.watch(meProvider).valueOrNull;
    // The saved home address is the delivery address until the customer picks another on the map.
    final home = me?.defaultAddress;
    if (home != null && ref.read(deliveryAddressProvider) == null) {
      Future.microtask(() => ref
              .read(deliveryAddressProvider.notifier)
              .state ??=
          PickedAddress(point: LatLng(home.lat, home.lng), text: home.text));
    }
    // Later these come from GET /cities/:id/verticals so the admin switch decides.
    const verticals = [
      ('Pharmacy', Color(0xFFE8461E), true),
      ('Grocery', Color(0xFF7A3CFF), false),
      ('Cosmetics', Color(0xFFD63384), false),
      ('Fresh sabzi', Color(0xFF1D8A4F), false),
    ];
    return Scaffold(
      appBar: AppBar(
        title: Text(me?.firstName.isNotEmpty == true
            ? 'Assalam o Alaikum, ${me!.firstName}'
            : 'Assalam o Alaikum'),
        actions: [
          IconButton(
            tooltip: 'Mera profile',
            icon: const Icon(Icons.person_outline),
            onPressed: () => context.push('/profile'),
          ),
          IconButton(
            tooltip: 'Mere orders',
            icon: const Icon(Icons.receipt_long_outlined),
            onPressed: () => context.push('/orders'),
          ),
          IconButton(
            tooltip: 'Logout',
            icon: const Icon(Icons.logout),
            onPressed: () => ref.read(sessionProvider.notifier).signOut(),
          ),
        ],
      ),
      body: ListView(
          padding: const EdgeInsets.fromLTRB(16, 0, 16, 24),
          children: [
            Text('Multan · $phone',
                style: t.bodyMedium!.copyWith(color: Colors.black54)),
            const SizedBox(height: 12),
            Container(
              padding: const EdgeInsets.all(18),
              decoration: BoxDecoration(
                  color: SkColors.brand,
                  borderRadius: BorderRadius.circular(18)),
              child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text('Dawai mangwayein',
                        style: t.titleLarge!.copyWith(
                            color: Colors.white, fontWeight: FontWeight.w800)),
                    const SizedBox(height: 4),
                    const Text(
                        'Qareeb ki pharmacies apni qeemat bhejengi, aap sasti chunein',
                        style: TextStyle(color: Colors.white)),
                    const SizedBox(height: 14),
                    for (final (kind, icon) in const [
                      (RxKind.prescription, Icons.receipt_long_outlined),
                      (RxKind.medicineList, Icons.edit_note),
                      (RxKind.medicinePhoto, Icons.medication_outlined),
                    ])
                      Padding(
                        padding: const EdgeInsets.only(bottom: 8),
                        child: SizedBox(
                          width: double.infinity,
                          child: FilledButton.icon(
                            style: FilledButton.styleFrom(
                                backgroundColor: Colors.white,
                                foregroundColor: SkColors.brand,
                                alignment: Alignment.centerLeft),
                            onPressed: () =>
                                context.push('/rx/new?kind=${kind.api}'),
                            icon: Icon(icon),
                            label: Text(kind.label),
                          ),
                        ),
                      ),
                  ]),
            ),
            // A nuskha sent earlier is easy to find again: prices waiting = green card on top.
            for (final r in openRx.take(2))
              Padding(
                padding: const EdgeInsets.only(top: 12),
                child: AttentionPulse(
                  active: r.status == RxStatus.quoted,
                  child: Card(
                    margin: EdgeInsets.zero,
                    color: r.status == RxStatus.quoted ? SkColors.okBg : null,
                    child: ListTile(
                      onTap: () async {
                        await context.push('/rx/${r.id}');
                        ref.invalidate(myOpenRxProvider);
                      },
                      leading: const Icon(Icons.description_outlined),
                      title: Text('Aap ka nuskha: ${r.label}',
                          style: const TextStyle(fontWeight: FontWeight.w700)),
                      trailing: const Icon(Icons.chevron_right),
                    ),
                  ),
                ),
              ),
            const SizedBox(height: 12),
            GridView.count(
              crossAxisCount: 2,
              shrinkWrap: true,
              physics: const NeverScrollableScrollPhysics(),
              mainAxisSpacing: 10,
              crossAxisSpacing: 10,
              childAspectRatio: 1.6,
              children: [
                for (final (name, color, open) in verticals)
                  Container(
                    padding: const EdgeInsets.all(14),
                    decoration: BoxDecoration(
                        color: open ? color : SkColors.line,
                        borderRadius: BorderRadius.circular(16)),
                    child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: [
                          Text(name,
                              style: t.titleMedium!.copyWith(
                                  fontWeight: FontWeight.w800,
                                  color: open ? Colors.white : Colors.black45)),
                          Text(open ? 'Abhi khula hai' : 'Jald aa raha hai',
                              style: TextStyle(
                                  color: open ? Colors.white : Colors.black45)),
                        ]),
                  ),
              ],
            ),
          ]),
    );
  }
}
