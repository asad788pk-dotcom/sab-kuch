import 'package:customer_app/features/alerts/answer_bell.dart';
import 'package:customer_app/features/alerts/answer_bell_banner.dart';
import 'package:customer_app/features/alerts/waiting_answer.dart';
import 'package:flutter/material.dart';
import 'package:flutter_core/flutter_core.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';

class _TestBell extends AnswerBell {
  _TestBell(Ref ref, AnswerBellState s) : super(ref, active: false) {
    state = s;
  }
}

const _quote = WaitingAnswer.quote(id: 'q1', requestId: 'r1', storeName: 'Pharmacy #8FCB', total: 1266);
const _change = WaitingAnswer.change(id: 'c1', orderId: 'o1', orderNumber: 'SK-2291', storeName: 'Pharmacy #8FCB', total: 990);

void main() {
  test('server list: bills and changed bills', () {
    final w = WaitingAnswers.fromJson({
      'quotes': [
        {
          'quotation_id': 'q1',
          'request_id': 'r1',
          'store_name': 'Pharmacy #8FCB',
          'total': 1266,
          'valid_until': '2026-12-14T11:30:00Z'
        },
      ],
      'changes': [
        {'change_id': 'c1', 'order_id': 'o1', 'order_number': 'SK-2291', 'store_name': 'Pharmacy #A1B2', 'total': '990.50'},
      ],
      'open': 2,
    });
    expect(w.items.length, 2);
    expect(w.open, 2);
    expect(w.items[0].key, 'q:q1');
    expect(w.items[0].screenKey, 'q:q1');
    expect(w.items[0].payload, 'rx:r1:q1');
    expect(w.items[0].validUntil, isNotNull);
    expect(w.items[1].isChange, isTrue);
    expect(w.items[1].total, 990.5);
    expect(w.items[1].screenKey, 'o:o1');
    expect(w.items[1].payload, 'order:o1');
  });

  test('a bill open on screen is quiet only while the app is in front', () {
    const s = AnswerBellState(items: [_quote, _change], viewing: {'q:q1'});
    expect(s.ringing.map((i) => i.key), ['c:c1']);
    expect(s.copyWith(foreground: false).ringing.length, 2);
    expect(s.copyWith(viewing: {}).ringing.length, 2);
    expect(const AnswerBellState().ringing, isEmpty);
  });

  Future<void> pumpBanner(WidgetTester t, AnswerBellState s) async {
    await t.pumpWidget(ProviderScope(
      overrides: [answerBellProvider.overrideWith((ref) => _TestBell(ref, s))],
      child: MaterialApp(
        theme: skTheme(),
        home: const Scaffold(body: Stack(children: [SizedBox.expand(), AnswerBellBanner()])),
      ),
    ));
    await t.pump(const Duration(milliseconds: 100));
  }

  testWidgets('banner: who, how much, and the two answers', (t) async {
    await pumpBanner(t, const AnswerBellState(items: [_quote, _change]));
    expect(find.text('Pharmacy ne bill bheja hai'), findsOneWidget);
    expect(find.textContaining('1,266'), findsOneWidget);
    expect(find.text('+1 aur bill intezar mein'), findsOneWidget);
    expect(find.text('Bill dekhein'), findsOneWidget);
    await t.tap(find.text('Rad karein'));
    await t.pump();
    expect(find.text('Haan, rad karein'), findsOneWidget);
    expect(find.textContaining('Doosri pharmacies'), findsOneWidget);
    await t.tap(find.text('Wapas'));
    await t.pump();
    expect(find.text('Haan, rad karein'), findsNothing);
    expect(t.takeException(), isNull);
    await t.pumpWidget(const SizedBox());
  });

  testWidgets('banner: changed bill warns that saying no cancels the order', (t) async {
    await pumpBanner(t, const AnswerBellState(items: [_change]));
    expect(find.text('Pharmacy ne bill badla hai'), findsOneWidget);
    await t.tap(find.text('Na manein'));
    await t.pump();
    expect(find.textContaining('cancel ho jayega'), findsOneWidget);
    await t.pumpWidget(const SizedBox());
  });

  testWidgets('banner hides when nothing rings or the bill is open', (t) async {
    await pumpBanner(t, const AnswerBellState(items: [_quote], viewing: {'q:q1'}));
    expect(find.text('Pharmacy ne bill bheja hai'), findsNothing);
    await pumpBanner(t, const AnswerBellState());
    expect(find.byType(FilledButton), findsNothing);
    await t.pumpWidget(const SizedBox());
  });
}
