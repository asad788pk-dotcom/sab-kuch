import 'package:flutter/material.dart';
import 'package:flutter_core/flutter_core.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:rider_app/app/providers.dart';
import 'package:rider_app/features/delivery/data/rider_repository.dart';
import 'package:rider_app/features/delivery/presentation/delivery_screen.dart';
import 'package:rider_app/features/shift/application/shift_controller.dart';
import 'package:rider_app/features/shift/presentation/shift_screen.dart';

void main() {
  testWidgets('go online -> offer card -> accept -> job -> delivery screen', (t) async {
    SkMap.demoTiles = true;
    await t.binding.setSurfaceSize(const Size(420, 1400));
    final repo = FakeRiderRepository();
    final container = ProviderContainer(overrides: [
      riderRepositoryProvider.overrideWithValue(repo),
      shiftProvider.overrideWith((ref) => ShiftController(repo, deviceGps: false)),
    ]);
    await t.pumpWidget(UncontrolledProviderScope(container: container, child: MaterialApp(theme: skTheme(), home: const ShiftScreen())));
    await t.pump(const Duration(milliseconds: 100));
    expect(find.text('Aap offline hain'), findsOneWidget);
    await t.runAsync(() => container.read(shiftProvider.notifier).setOnline(true));
    await t.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 4300)));
    await t.pump(const Duration(milliseconds: 300));
    expect(find.text('Naya order!'), findsOneWidget);
    await t.runAsync(() => container.read(shiftProvider.notifier).respond(true));
    await t.pump(const Duration(milliseconds: 300));
    expect(find.textContaining('Pharmacy se uthayein'), findsOneWidget);
    final job = container.read(shiftProvider).jobs.single;
    await t.pumpWidget(UncontrolledProviderScope(container: container, child: MaterialApp(theme: skTheme(), home: DeliveryScreen(jobId: job.id))));
    await t.pump(const Duration(milliseconds: 300));
    // R2: pickup checklist must be ticked before the pickup button works.
    expect(find.text('Pehle teeno cheezein check karein'), findsOneWidget);
    expect(find.text('Pharmacy pohanch kar pack uthayein'), findsOneWidget); // live timer
    for (final cb in find.byType(Checkbox).evaluate().toList()) {
      await t.tap(find.byWidget(cb.widget));
      await t.pump();
    }
    await t.tap(find.text('Pack utha liya, customer ki taraf'));
    await t.pump(const Duration(seconds: 1));
    await t.pump(const Duration(seconds: 1));
    // R3/R4: cash + keypad. Wrong code first.
    expect(find.text('Customer tak pohanchein'), findsOneWidget);
    expect(find.text('Rs 1,266'), findsOneWidget);
    for (final k in ['1', '2', '3', '4']) {
      await t.tap(find.widgetWithText(OutlinedButton, k));
      await t.pump();
    }
    await t.tap(find.text('Deliver ho gaya'));
    await t.pump(const Duration(seconds: 1));
    await t.pump(const Duration(seconds: 1));
    expect(find.text('Ghalat code. 4 koshishein baqi.'), findsOneWidget);
    expect(find.text('4 koshishein baqi'), findsOneWidget);
    for (final k in ['4', '8', '1', '7']) {
      await t.tap(find.widgetWithText(OutlinedButton, k));
      await t.pump();
    }
    await t.tap(find.text('Deliver ho gaya'));
    await t.pump(const Duration(seconds: 1));
    await t.pump(const Duration(seconds: 1));
    // R5: summary with earning and cash.
    expect(find.text('Order deliver ho gaya. Shabash!'), findsOneWidget);
    expect(find.text('Rs 112'), findsOneWidget);
    expect(t.takeException(), isNull);
    await t.runAsync(() => container.read(shiftProvider.notifier).setOnline(false));
    await t.pumpWidget(const SizedBox());
    container.dispose();
  });
}
