import 'package:flutter_test/flutter_test.dart';
import 'package:customer_app/features/market/data/basket.dart';

void main() {
  test('one cart with two shops and a medicine bill parses', () {
    final b = Basket.fromJson({
      'parts': [
        {'key': 'shop:a', 'kind': 'shop', 'storeId': 'a', 'storeName': 'Grocery #3FA1', 'typeName': 'Grocery', 'deliveryMode': 'platform_rider',
         'items': [{'variantId': 'v1', 'name': 'Chawal', 'label': '1 kg', 'quantity': 2, 'unitPrice': 380, 'lineTotal': 760, 'inStock': true}],
         'subtotal': 760, 'deliveryFeeNormal': 120, 'deliveryFee': 120, 'total': 880, 'problem': null},
        {'key': 'rx:q', 'kind': 'rx', 'storeId': 'p', 'storeName': 'Pharmacy #8FCB', 'quotationId': 'q', 'deliveryMode': 'platform_rider',
         'items': [{'itemId': 'i1', 'name': 'Panadol', 'label': 'strip', 'quantity': 1, 'unitPrice': '45.50', 'lineTotal': '45.50'}],
         'subtotal': 45.5, 'deliveryFeeNormal': 100, 'deliveryFee': 50, 'total': 95.5, 'problem': null},
        {'key': 'shop:c', 'kind': 'shop', 'storeId': 'c', 'storeName': 'Cosmetics #11AA', 'deliveryMode': 'store_rider',
         'items': [], 'subtotal': 0, 'problem': 'Dukaan abhi band hai.'},
      ],
      'subtotal': 805.5, 'deliveryFee': 170, 'deliverySaving': 50, 'total': 975.5, 'canOrder': true, 'stopFee': 50, 'maxShops': 6,
    });
    expect(b.parts, hasLength(3));
    expect(b.parts[1].isMedicineBill, isTrue);
    expect(b.parts[1].items.first.unitPrice, 45.5);
    expect(b.parts[2].ownRider, isTrue);
    expect(b.parts[2].problem, isNotNull);
    expect(b.count, 3);
    expect(b.deliverySaving, 50);
  });

  test('placed order shows each shop bill', () {
    final g = OrderGroup.fromJson({
      'id': 'g', 'group_number': 'G-MUL-261214-00001', 'status': 'placed', 'delivery_address': 'Gulgasht',
      'subtotal': 805.5, 'delivery_fee': 170, 'delivery_saving': 50, 'total_amount': 975.5, 'amount_due': 975.5,
      'orders': [
        {'id': 'o1', 'order_number': 'MUL-1', 'status': 'placed', 'store_name': 'Grocery #3FA1', 'subtotal': 760, 'delivery_fee': 120,
         'total_amount': 880, 'delivery_otp': null, 'items': [{'name': 'Chawal', 'label': '1 kg', 'quantity': 2, 'line_total': 760}]},
        {'id': 'o2', 'order_number': 'MUL-2', 'status': 'rider_assigned', 'store_name': 'Pharmacy #8FCB', 'subtotal': 45.5, 'delivery_fee': 50,
         'total_amount': 95.5, 'delivery_otp': '4821', 'items': []},
      ],
    });
    expect(g.bills, hasLength(2));
    expect(g.bills[1].deliveryCode, '4821');
    expect(statusWords(g.status), 'Dukaan ke jawab ka intezar');
  });
}
