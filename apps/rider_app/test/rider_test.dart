import 'package:flutter_test/flutter_test.dart';
import 'package:rider_app/features/delivery/data/rider_repository.dart';
import 'package:rider_app/features/offers/domain/models.dart';

void main() {
  test('job parses NUMERIC strings and COD', () {
    final j = Job.fromJson({
      'id': 'o1', 'order_number': 'SK-1', 'status': 'rider_assigned', 'payment_method': 'COD', 'total_amount': '1266.00',
      'rider_fee': '112.00', 'drop_lat': 30.19, 'drop_lng': 71.48, 'store_lat': '30.2', 'store_lng': '71.46',
    });
    expect(j.cashToCollect, 1266);
    expect(j.pickedUp, isFalse);
    expect(rupees(1266), 'Rs 1,266');
  });

  test('demo: offer -> accept -> pick up -> wrong OTP rejected -> right OTP delivers', () async {
    final r = FakeRiderRepository();
    final first = r.offers().first;
    await r.setOnline(true);
    final o = await first.timeout(const Duration(seconds: 6));
    await r.respond(o.id, true);
    final job = (await r.jobs()).single;
    await r.pickedUp(job.id);
    expect((await r.jobs()).single.pickedUp, isTrue);
    await expectLater(r.deliver(job.id, '0000'), throwsException);
    await r.deliver(job.id, '4817');
    expect(await r.jobs(), isEmpty);
    final w = await r.wallet();
    expect(w.cashInHand, 1340 + 1266);
    expect(w.earned, 480 + 112);
    await r.setOnline(false);
  });
}
