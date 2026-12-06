import 'package:flutter/material.dart';
import 'package:flutter_core/flutter_core.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../app/providers.dart';
import '../../orders/presentation/my_orders_screen.dart' show myOpenRxProvider;
import '../../pharmacy_rx/domain/models.dart' show RxStatus;

class HomeScreen extends ConsumerWidget {
  const HomeScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final t = Theme.of(context).textTheme;
    final phone = ref.watch(sessionProvider)?.phone ?? '';
    final openRx = ref.watch(myOpenRxProvider).valueOrNull ?? const [];
    // Later these come from GET /cities/:id/verticals so the admin switch decides.
    const verticals = [
      ('Pharmacy', Color(0xFFE8461E), true),
      ('Grocery', Color(0xFF7A3CFF), false),
      ('Cosmetics', Color(0xFFD63384), false),
      ('Fresh sabzi', Color(0xFF1D8A4F), false),
    ];
    return Scaffold(
      appBar: AppBar(
        title: const Text('Assalam o Alaikum'),
        actions: [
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
      body: ListView(padding: const EdgeInsets.fromLTRB(16, 0, 16, 24), children: [
        Text('Multan · $phone', style: t.bodyMedium!.copyWith(color: Colors.black54)),
        const SizedBox(height: 12),
        Container(
          padding: const EdgeInsets.all(18),
          decoration: BoxDecoration(color: SkColors.brand, borderRadius: BorderRadius.circular(18)),
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text('Nuskha upload karein', style: t.titleLarge!.copyWith(color: Colors.white, fontWeight: FontWeight.w800)),
            const SizedBox(height: 4),
            const Text('Photo bhejein, qareeb ki pharmacies apni qeemat bhejengi', style: TextStyle(color: Colors.white)),
            const SizedBox(height: 14),
            FilledButton.icon(
              style: FilledButton.styleFrom(backgroundColor: Colors.white, foregroundColor: SkColors.brand),
              onPressed: () => context.push('/rx/new'),
              icon: const Icon(Icons.photo_camera_outlined),
              label: const Text('Prescription upload'),
            ),
          ]),
        ),
        // A nuskha sent earlier is easy to find again: prices waiting = green card on top.
        for (final r in openRx.take(2))
          Card(
            margin: const EdgeInsets.only(top: 12),
            color: r.status == RxStatus.quoted ? SkColors.okBg : null,
            child: ListTile(
              onTap: () async {
                await context.push('/rx/${r.id}');
                ref.invalidate(myOpenRxProvider);
              },
              leading: const Icon(Icons.description_outlined),
              title: Text('Aap ka nuskha: ${r.label}', style: const TextStyle(fontWeight: FontWeight.w700)),
              trailing: const Icon(Icons.chevron_right),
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
                decoration: BoxDecoration(color: open ? color : SkColors.line, borderRadius: BorderRadius.circular(16)),
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, mainAxisAlignment: MainAxisAlignment.spaceBetween, children: [
                  Text(name, style: t.titleMedium!.copyWith(fontWeight: FontWeight.w800, color: open ? Colors.white : Colors.black45)),
                  Text(open ? 'Abhi khula hai' : 'Jald aa raha hai', style: TextStyle(color: open ? Colors.white : Colors.black45)),
                ]),
              ),
          ],
        ),
      ]),
    );
  }
}
