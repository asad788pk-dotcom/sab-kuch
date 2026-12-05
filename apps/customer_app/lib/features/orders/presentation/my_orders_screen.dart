import 'package:flutter/material.dart';
import 'package:flutter_core/flutter_core.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../app/providers.dart';
import '../../pharmacy_rx/domain/models.dart' show rupees;
import '../domain/order.dart';

final myOrdersProvider = FutureProvider.autoDispose<List<OrderSummary>>((ref) => ref.watch(ordersRepositoryProvider).mine());

class MyOrdersScreen extends ConsumerWidget {
  const MyOrdersScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final orders = ref.watch(myOrdersProvider);
    return Scaffold(
      appBar: AppBar(title: const Text('Mere orders')),
      body: RefreshIndicator(
        onRefresh: () => ref.refresh(myOrdersProvider.future),
        child: orders.when(
          loading: () => const Center(child: CircularProgressIndicator()),
          error: (e, _) => ListView(children: [Padding(padding: const EdgeInsets.all(24), child: Text(friendlyError(e)))]),
          data: (list) => list.isEmpty
              ? ListView(children: const [Padding(padding: EdgeInsets.all(24), child: Text('Abhi tak koi order nahi.'))])
              : ListView(padding: const EdgeInsets.fromLTRB(16, 0, 16, 24), children: [
                  for (final o in list)
                    Card(
                      child: ListTile(
                        onTap: () => context.push('/order/${o.id}'),
                        title: Text('#${o.number} · ${o.storeName}', style: const TextStyle(fontWeight: FontWeight.w700)),
                        subtitle: Text(o.status.label, style: TextStyle(color: o.status.isClosed ? Colors.black54 : SkColors.brand)),
                        trailing: Text(rupees(o.total), style: const TextStyle(fontWeight: FontWeight.w700)),
                      ),
                    ),
                ]),
        ),
      ),
    );
  }
}
