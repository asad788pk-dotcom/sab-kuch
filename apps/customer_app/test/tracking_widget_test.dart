import 'package:customer_app/app/providers.dart';
import 'package:customer_app/features/orders/data/orders_repository.dart';
import 'package:customer_app/features/orders/presentation/order_tracking_screen.dart';
import 'package:flutter/material.dart';
import 'package:flutter_core/flutter_core.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  testWidgets('tracking screen renders map, steps and totals without errors', (t) async {
    SkMap.demoTiles = true;
    await t.binding.setSurfaceSize(const Size(420, 1600));
    await t.pumpWidget(ProviderScope(
      overrides: [ordersRepositoryProvider.overrideWithValue(FakeOrdersRepository())],
      child: MaterialApp(theme: skTheme(), home: const OrderTrackingScreen(orderId: 'demo-order', justPlaced: true)),
    ));
    await t.pump(const Duration(milliseconds: 400));
    expect(find.text('Order lag gaya!'), findsOneWidget);
    expect(find.text('Pharmacy kar rahi hai'), findsNothing);
    expect(find.textContaining('Order #SK-2291'), findsOneWidget);
    expect(find.text('Kul (ghar par cash)'), findsOneWidget);
    expect(t.takeException(), isNull);
    await t.pumpWidget(const SizedBox()); // dispose timers
  });
}
