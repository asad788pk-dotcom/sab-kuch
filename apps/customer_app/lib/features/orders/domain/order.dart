import 'package:latlong2/latlong.dart';
import 'package:flutter_core/flutter_core.dart';

double _num(Object? v) =>
    v == null ? 0 : (v is num ? v.toDouble() : double.tryParse('$v') ?? 0);
LatLng? _pt(Object? lat, Object? lng) =>
    lat == null || lng == null ? null : LatLng(_num(lat), _num(lng));

/// Server order statuses, in the order a delivery normally moves through them.
enum OrderStatus {
  pendingPayment('pending_payment', 'Waiting for payment', 'ادائیگی کا انتظار'),
  placed('placed', 'Order is being processed', 'آرڈر پروسیس میں ہے'),
  accepted('accepted', 'The shop is packing', 'دکان پیک کر رہی ہے'),
  readyForPickup('ready_for_pickup', 'Packed, finding a rider', 'پیک ہو گیا، رائیڈر ڈھونڈا جا رہا ہے'),
  riderAssigned('rider_assigned', 'Rider is going to the shop', 'رائیڈر دکان جا رہا ہے'),
  pickedUp('picked_up', 'Rider is on the way', 'رائیڈر راستے میں ہے'),
  delivered('delivered', 'Delivered', 'پہنچ گیا'),
  cancelled('cancelled', 'Cancelled', 'کینسل ہو گیا'),
  rejected('rejected', 'Sorry, the items could not be found', 'معذرت، سامان نہیں مل سکا'),
  returned('returned', 'Returned', 'واپس چلا گیا');

  const OrderStatus(this.api, this._en, this._ur);
  final String api, _en, _ur;
  String get label => tx(_en, _ur);

  static OrderStatus parse(String s) =>
      values.firstWhere((v) => v.api == s, orElse: () => placed);

  bool get isClosed => index >= delivered.index;
  bool get showsOtp =>
      this == riderAssigned || this == pickedUp || this == readyForPickup;

  /// The happy path shown as a step list.
  static const journey = [
    placed,
    accepted,
    readyForPickup,
    riderAssigned,
    pickedUp,
    delivered
  ];
}

class OrderItem {
  OrderItem.fromJson(Map<String, dynamic> j)
      : name = '${j['product_name']} ${j['variant_label'] ?? ''}'.trim(),
        quantity = (j['quantity'] as num?)?.toInt() ??
            int.tryParse('${j['quantity']}') ??
            1,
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
        discount = _num(j['discount_amount']),
        paymentMethod = '${j['payment_method']}',
        otp = j['delivery_otp'] as String?,
        storeName = j['store_name'] as String? ?? tx('Shop', 'دکان'),
        isMedicine = j['type_slug'] == 'pharmacy' ||
            j['order_flow'] == 'prescription_quote' ||
            j['prescription_id'] != null,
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
        cancelReason = j['cancel_reason'] as String?,
        customerNotice = j['customer_notice'] as String?,
        pendingChange = j['pending_change'] is Map
            ? BillChange.fromJson(
                Map<String, dynamic>.from(j['pending_change'] as Map))
            : null,
        items = [
          for (final i in (j['items'] as List? ?? const []))
            OrderItem.fromJson(Map<String, dynamic>.from(i as Map))
        ];

  final String id, number, paymentMethod, storeName, address;

  /// Medicine order (pharmacy): the screens say "dawai" and "pharmacy"; other shops get plain words.
  final bool isMedicine;
  final OrderStatus status;
  final double total, deliveryFee;
  /// The pharmacy's discount off the full medicine rate (0 = none).
  final double discount;
  final String? otp, storePhone, riderName, riderPhone, riderVehicle;
  final LatLng? drop, store, rider;
  final List<OrderItem> items;
  final String? cancelReason;

  /// The pharmacy had less of a medicine the customer raised: what it is sending instead (and the new bill).
  final String? customerNotice;

  /// The pharmacy changed the bill (medicine not in stock, substitute): the customer approves or declines.
  final BillChange? pendingChange;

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
        changePending = j['change_status'] == 'pending',
        groupId = j['group_id'] as String?,
        groupNumber = j['group_number'] as String?,
        groupShops = (j['group_shop_count'] as num?)?.toInt() ?? 0,
        createdAt = DateTime.tryParse('${j['created_at']}')?.toLocal();
  final String id, number, storeName;
  /// Part of one order with several shops ("Meri cart"): its shared number and shop count.
  final String? groupId, groupNumber;
  final int groupShops;
  final OrderStatus status;
  final double total;
  final bool changePending;
  final DateTime? createdAt;
}

/// One line of a bill (before or after a pharmacy's change).
class BillLine {
  BillLine.fromJson(Map<String, dynamic> j)
      : name = '${j['product_name']} ${j['variant_label'] ?? ''}'.trim(),
        quantity = (j['quantity'] as num?)?.toInt() ??
            int.tryParse('${j['quantity']}') ??
            1,
        unitPrice = _num(j['unit_price']),
        note = (j['note'] as String?)?.trim().isEmpty ?? true
            ? null
            : (j['note'] as String).trim();
  final String name;
  final int quantity;
  final double unitPrice;
  final String? note;
  double get total => unitPrice * quantity;
}

/// A change the pharmacy asks the customer to approve.
class BillChange {
  BillChange.fromJson(Map<String, dynamic> j)
      : id = j['id'] as String,
        note = j['note'] as String?,
        oldTotal = _num(j['old_total']),
        newTotal = _num(j['new_total']),
        newSubtotal = _num(j['new_subtotal']),
        oldItems = [
          for (final i in (j['old_items'] as List? ?? const []))
            BillLine.fromJson(Map<String, dynamic>.from(i as Map))
        ],
        newItems = [
          for (final i in (j['new_items'] as List? ?? const []))
            BillLine.fromJson(Map<String, dynamic>.from(i as Map))
        ];
  final String id;
  final String? note;
  final double oldTotal, newTotal, newSubtotal;
  final List<BillLine> oldItems, newItems;
}
