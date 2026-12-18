import 'package:flutter_core/flutter_core.dart';
/// "Meri cart": one cart with several shops' saman (and a pharmacist's medicine bill), one payment.
/// The server splits it into one order per shop, each with its own bill.

num _n(Object? v) => v is num ? v : num.tryParse('${v ?? ''}') ?? 0;
num? _nn(Object? v) => v == null ? null : _n(v);
String? _s(Object? v) => v?.toString();

class BasketItem {
  const BasketItem({this.variantId, this.itemId, required this.name, this.label = '', required this.quantity, required this.unitPrice,
      required this.lineTotal, this.inStock = true});
  final String? variantId; // shop saman
  final String? itemId;    // a line of a medicine bill
  final String name, label;
  final int quantity;
  final num unitPrice, lineTotal;
  final bool inStock;
  factory BasketItem.fromJson(Map j) => BasketItem(
        variantId: _s(j['variantId']),
        itemId: _s(j['itemId']),
        name: '${j['name'] ?? ''}',
        label: '${j['label'] ?? ''}',
        quantity: _n(j['quantity']).toInt(),
        unitPrice: _n(j['unitPrice']),
        lineTotal: _n(j['lineTotal']),
        inStock: j['inStock'] != false,
      );
}

/// One shop inside the cart.
class BasketPart {
  const BasketPart({required this.key, required this.isMedicineBill, required this.storeId, required this.storeName, this.typeName = '',
      this.color, this.quotationId, required this.items, required this.subtotal, this.discount = 0, this.deliveryFee, this.deliveryFeeNormal,
      this.total, this.problem, this.ownRider = false});
  final String key;
  final bool isMedicineBill;
  final String storeId, storeName, typeName;
  final String? color, quotationId, problem;
  final List<BasketItem> items;
  final num subtotal;
  /// The pharmacy's discount off the medicines (0 for a shop's cart).
  final num discount;
  final num? deliveryFee, deliveryFeeNormal, total;
  /// The shop delivers itself (or pickup): its delivery is not shared with the other shops.
  final bool ownRider;
  int get count => items.fold(0, (s, i) => s + i.quantity);
  factory BasketPart.fromJson(Map j) => BasketPart(
        key: '${j['key']}',
        isMedicineBill: j['kind'] == 'rx',
        storeId: '${j['storeId']}',
        storeName: '${j['storeName'] ?? ''}',
        typeName: '${j['typeName'] ?? ''}',
        color: _s(j['color']),
        quotationId: _s(j['quotationId']),
        items: [for (final i in (j['items'] as List? ?? const [])) BasketItem.fromJson(i as Map)],
        subtotal: _n(j['subtotal']),
        discount: _n(j['discount']),
        deliveryFee: _nn(j['deliveryFee']),
        deliveryFeeNormal: _nn(j['deliveryFeeNormal']),
        total: _nn(j['total']),
        problem: _s(j['problem']),
        ownRider: j['deliveryMode'] != null && j['deliveryMode'] != 'platform_rider',
      );
}

class Basket {
  const Basket({this.parts = const [], this.subtotal = 0, this.discount = 0, this.deliveryFee, this.deliverySaving = 0, this.total, this.canOrder = false,
      this.stopFee = 50, this.maxShops = 6});
  final List<BasketPart> parts;
  final num subtotal, discount, deliverySaving, stopFee;
  final num? deliveryFee, total;
  final bool canOrder;
  final int maxShops;
  bool get isEmpty => parts.isEmpty;
  int get count => parts.fold(0, (s, p) => s + p.count);
  factory Basket.fromJson(Map j) => Basket(
        parts: [for (final p in (j['parts'] as List? ?? const [])) BasketPart.fromJson(p as Map)],
        subtotal: _n(j['subtotal']),
        discount: _n(j['discount']),
        deliveryFee: _nn(j['deliveryFee']),
        deliverySaving: _n(j['deliverySaving']),
        total: _nn(j['total']),
        canOrder: j['canOrder'] == true,
        stopFee: _n(j['stopFee'] ?? 50),
        maxShops: _n(j['maxShops'] ?? 6).toInt(),
      );
}

/// What checkout gives back: one order number for everything, one order per shop.
class PlacedGroup {
  const PlacedGroup({required this.groupId, required this.groupNumber, required this.total, required this.orderIds});
  final String groupId, groupNumber;
  final num total;
  final List<String> orderIds;
  factory PlacedGroup.fromJson(Map j) => PlacedGroup(
        groupId: '${j['groupId']}',
        groupNumber: '${j['groupNumber'] ?? ''}',
        total: _n(j['total']),
        orderIds: [for (final o in (j['orders'] as List? ?? const [])) '${(o as Map)['id']}'],
      );
}

class GroupBillLine {
  const GroupBillLine({required this.name, this.label = '', required this.quantity, required this.lineTotal});
  final String name, label;
  final int quantity;
  final num lineTotal;
  factory GroupBillLine.fromJson(Map j) => GroupBillLine(
      name: '${j['name'] ?? ''}', label: '${j['label'] ?? ''}', quantity: _n(j['quantity']).toInt(), lineTotal: _n(j['line_total']));
}

/// One shop's own bill inside the order.
class GroupBill {
  const GroupBill({required this.orderId, required this.orderNumber, required this.status, required this.storeName, this.typeName = '',
      this.color, required this.subtotal, this.discount = 0, required this.deliveryFee, required this.total, this.deliveryCode,
      this.items = const []});
  final String orderId, orderNumber, status, storeName, typeName;
  final String? color, deliveryCode;
  final num subtotal, discount, deliveryFee, total;
  final List<GroupBillLine> items;
  factory GroupBill.fromJson(Map j) => GroupBill(
        orderId: '${j['id']}',
        orderNumber: '${j['order_number'] ?? ''}',
        status: '${j['status'] ?? ''}',
        storeName: '${j['store_name'] ?? ''}',
        typeName: '${j['type_name'] ?? ''}',
        color: _s(j['color']),
        subtotal: _n(j['subtotal']),
        discount: _n(j['discount_amount']),
        deliveryFee: _n(j['delivery_fee']),
        total: _n(j['total_amount']),
        deliveryCode: _s(j['delivery_otp']),
        items: [for (final i in (j['items'] as List? ?? const [])) GroupBillLine.fromJson(i as Map)],
      );
}

class OrderGroup {
  const OrderGroup({required this.id, required this.number, required this.status, required this.address, required this.subtotal,
      this.discount = 0, required this.deliveryFee, required this.deliverySaving, required this.total, required this.amountDue,
      required this.bills});
  final String id, number, status, address;
  final num subtotal, discount, deliveryFee, deliverySaving, total, amountDue;
  final List<GroupBill> bills;
  factory OrderGroup.fromJson(Map j) => OrderGroup(
        id: '${j['id']}',
        number: '${j['group_number'] ?? ''}',
        status: '${j['status'] ?? ''}',
        address: '${j['delivery_address'] ?? ''}',
        subtotal: _n(j['subtotal']),
        discount: _n(j['discount']),
        deliveryFee: _n(j['delivery_fee']),
        deliverySaving: _n(j['delivery_saving']),
        total: _n(j['total_amount']),
        amountDue: _n(j['amount_due']),
        bills: [for (final o in (j['orders'] as List? ?? const [])) GroupBill.fromJson(o as Map)],
      );
}

/// Plain words for one order's (or the whole group's) status.
String statusWords(String s) => switch (s) {
      'pending_payment' => tx('Waiting for payment', 'ادائیگی کا انتظار'),
      'placed' => tx('Waiting for the shop to answer', 'دکان کے جواب کا انتظار'),
      'accepted' || 'preparing' => tx('Being prepared', 'تیار ہو رہا ہے'),
      'ready_for_pickup' => tx('Ready, rider is coming', 'تیار، رائیڈر آ رہا ہے'),
      'rider_assigned' => tx('Rider is coming', 'رائیڈر آ رہا ہے'),
      'picked_up' || 'on_the_way' => tx('On the way', 'راستے میں'),
      'partly_delivered' => tx('Some items delivered', 'کچھ سامان پہنچ گیا'),
      'delivered' => tx('Delivered', 'پہنچ گیا'),
      'cancelled' => tx('Cancelled', 'کینسل ہو گیا'),
      'rejected' => tx('The shop declined', 'دکان نے منع کر دیا'),
      _ => s,
    };
