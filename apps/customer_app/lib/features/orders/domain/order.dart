import 'package:latlong2/latlong.dart';

double _num(Object? v) => v == null ? 0 : (v is num ? v.toDouble() : double.tryParse('$v') ?? 0);
LatLng? _pt(Object? lat, Object? lng) => lat == null || lng == null ? null : LatLng(_num(lat), _num(lng));

/// Server order statuses, in the order a delivery normally moves through them.
enum OrderStatus {
  pendingPayment('pending_payment', 'Payment ka intezar'),
  placed('placed', 'Order mil gaya'),
  accepted('accepted', 'Pharmacy pack kar rahi hai'),
  readyForPickup('ready_for_pickup', 'Pack ho gaya, rider dhoonda ja raha hai'),
  riderAssigned('rider_assigned', 'Rider pharmacy ja raha hai'),
  pickedUp('picked_up', 'Rider raastay mein hai'),
  delivered('delivered', 'Pohanch gaya'),
  cancelled('cancelled', 'Cancel ho gaya'),
  rejected('rejected', 'Pharmacy ne mana kar diya'),
  returned('returned', 'Wapas chala gaya');

  const OrderStatus(this.api, this.label);
  final String api, label;

  static OrderStatus parse(String s) => values.firstWhere((v) => v.api == s, orElse: () => placed);

  bool get isClosed => index >= delivered.index;
  bool get showsOtp => this == riderAssigned || this == pickedUp || this == readyForPickup;

  /// The happy path shown as a step list.
  static const journey = [placed, accepted, readyForPickup, riderAssigned, pickedUp, delivered];
}

class OrderItem {
  OrderItem.fromJson(Map<String, dynamic> j)
      : name = '${j['product_name']} ${j['variant_label'] ?? ''}'.trim(),
        quantity = (j['quantity'] as num?)?.toInt() ?? int.tryParse('${j['quantity']}') ?? 1,
        lineTotal = _num(j['line_total']);
  final String name;
  final int quantity;
  final double lineTotal;
}

class OrderDetail {
  OrderDetail.fromJson(Map<String, dynamic> j)
      : id = j['id'] as String,
        number = '${j['order_number']}',
        status = OrderStatus.parse(j['status'] as String),
        total = _num(j['total_amount']),
        deliveryFee = _num(j['delivery_fee']),
        paymentMethod = '${j['payment_method']}',
        otp = j['delivery_otp'] as String?,
        storeName = j['store_name'] as String? ?? 'Pharmacy',
        storePhone = j['store_phone'] as String?,
        riderName = j['rider_name'] as String?,
        riderPhone = j['rider_phone'] as String?,
        riderVehicle = j['rider_vehicle'] as String?,
        address = j['delivery_address'] as String? ?? '',
        drop = _pt(j['drop_lat'], j['drop_lng']),
        store = _pt(j['store_lat'], j['store_lng']),
        rider = _pt(j['rider_lat'], j['rider_lng']),
        timerLabel = j['timer_label'] as String?,
        timerStart = DateTime.tryParse('${j['timer_started_at']}')?.toLocal(),
        timerDue = DateTime.tryParse('${j['timer_due_at']}')?.toLocal(),
        items = [for (final i in (j['items'] as List? ?? const [])) OrderItem.fromJson(Map<String, dynamic>.from(i as Map))];

  final String id, number, paymentMethod, storeName, address;
  final OrderStatus status;
  final double total, deliveryFee;
  final String? otp, storePhone, riderName, riderPhone, riderVehicle;
  final LatLng? drop, store, rider;
  final List<OrderItem> items;
  /// Live countdown for the current step (pharmacy accepts / packs, rider comes / delivers).
  final String? timerLabel;
  final DateTime? timerStart, timerDue;
}

class OrderSummary {
  OrderSummary.fromJson(Map<String, dynamic> j)
      : id = j['id'] as String,
        number = '${j['order_number']}',
        status = OrderStatus.parse(j['status'] as String),
        total = _num(j['total_amount']),
        storeName = j['store_name'] as String? ?? '',
        createdAt = DateTime.tryParse('${j['created_at']}')?.toLocal();
  final String id, number, storeName;
  final OrderStatus status;
  final double total;
  final DateTime? createdAt;
}
