import 'package:customer_app/features/pharmacy_rx/data/fake_rx_repository.dart';
import 'package:customer_app/features/orders/data/orders_repository.dart';
import 'package:customer_app/features/orders/domain/order.dart';
import 'package:customer_app/features/pharmacy_rx/domain/models.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  test('parses server shape with NUMERIC strings', () {
    final rx = RxRequest.fromJson({
      'id': 'r1',
      'status': 'quoted',
      'ai_extracted_data': {
        'is_prescription': true,
        'legibility': 'clear',
        'medicines': [
          {'raw_text': 'Panadol 500', 'brand_name': 'Panadol', 'strength': '500mg', 'confidence': 0.9, 'is_controlled_suspected': false},
        ],
      },
      'quotations': [
        {
          'id': 'q1', 'store_name': 'Ali', 'distance_m': 1800, 'subtotal': '1166.00', 'delivery_fee': '100.00',
          'total_amount': '1266.00', 'items': [
            {'medicine_name': 'Panadol', 'quantity': 10, 'unit_label': 'goli', 'unit_price': '3.50', 'line_total': '35.00', 'is_substitute': true},
          ],
        },
      ],
    });
    expect(rx.status, RxStatus.quoted);
    expect(rx.extraction!.medicines.single.title, 'Panadol 500mg');
    expect(rx.quotations.single.total, 1266);
    expect(rx.quotations.single.hasSubstitute, isTrue);
    expect(rupees(1266), 'Rs 1,266');
  });

  test('demo repository walks through the journey', () async {
    final repo = FakeRxRepository();
    final id = await repo.upload(const [], lat: 30.1, lng: 71.5, addressText: 'Gulgasht, Multan');
    expect((await repo.get(id)).status, RxStatus.ocrProcessing);
    expect(await repo.accept('q-ali', PaymentMethod.cod), 'demo-order');
    expect((await repo.get(id)).status, RxStatus.accepted);
  });

  test('order detail parses coordinates and OTP', () async {
    final o = OrderDetail.fromJson({
      'id': 'o1', 'order_number': 'SK-1', 'status': 'picked_up', 'total_amount': '1266.00', 'delivery_fee': '100.00',
      'payment_method': 'COD', 'delivery_otp': '4817', 'drop_lat': 30.19, 'drop_lng': 71.48, 'store_lat': '30.2', 'store_lng': '71.46',
      'items': [{'product_name': 'Panadol', 'variant_label': '500mg', 'quantity': 10, 'line_total': '35.00'}],
    });
    expect(o.status, OrderStatus.pickedUp);
    expect(o.status.showsOtp, isTrue);
    expect(o.store!.latitude, 30.2);
    expect(o.items.single.name, 'Panadol 500mg');
    final fake = FakeOrdersRepository();
    expect((await fake.get('x')).status, OrderStatus.placed);
  });
}
