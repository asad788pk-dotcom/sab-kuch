import 'package:flutter_core/flutter_core.dart';
/// Something a pharmacy sent the customer that waits for a yes or no. While any is open the app rings.
///   quote:  a priced bill for a prescription / medicine list ("Order lagayein" or "Rad karein")
///   change: a changed bill on an order already placed ("Maan lein" or "Na manein")
class WaitingAnswer {
  const WaitingAnswer.quote({
    required this.id,
    required this.requestId,
    required this.storeName,
    required this.total,
    this.validUntil,
  })  : isChange = false,
        orderId = null,
        orderNumber = null;

  const WaitingAnswer.change({
    required this.id,
    required String this.orderId,
    required this.storeName,
    required this.total,
    this.orderNumber,
  })  : isChange = true,
        requestId = null,
        validUntil = null;

  /// Quotation id, or change-request id.
  final String id;
  final bool isChange;
  final String? requestId, orderId, orderNumber;
  final String storeName;
  final double total;
  final DateTime? validUntil;

  /// Unique per item (a new bill from the same pharmacy is a new ring).
  String get key => isChange ? 'c:$id' : 'q:$id';

  /// The screen that shows this item: while it is open the bell is quiet for it.
  String get screenKey => isChange ? 'o:$orderId' : 'q:$id';

  /// Opened from the notification: which screen to show.
  String get payload => isChange ? 'order:$orderId' : 'rx:$requestId:$id';
}

/// GET /me/waiting-answers
class WaitingAnswers {
  const WaitingAnswers(this.items, {this.open = 0});
  const WaitingAnswers.none()
      : items = const [],
        open = 0;

  factory WaitingAnswers.fromJson(Map<String, dynamic> j) {
    double n(Object? v) => v is num ? v.toDouble() : double.tryParse('$v') ?? 0;
    return WaitingAnswers([
      for (final x in (j['quotes'] as List? ?? const []))
        if (x is Map)
          WaitingAnswer.quote(
            id: '${x['quotation_id']}',
            requestId: '${x['request_id']}',
            storeName: x['store_name'] as String? ?? tx('Pharmacy', 'فارمیسی'),
            total: n(x['total']),
            validUntil: DateTime.tryParse('${x['valid_until']}')?.toLocal(),
          ),
      for (final x in (j['changes'] as List? ?? const []))
        if (x is Map)
          WaitingAnswer.change(
            id: '${x['change_id']}',
            orderId: '${x['order_id']}',
            orderNumber: x['order_number'] as String?,
            storeName: x['store_name'] as String? ?? tx('Pharmacy', 'فارمیسی'),
            total: n(x['total']),
          ),
    ], open: (j['open'] as num?)?.toInt() ?? 0);
  }

  final List<WaitingAnswer> items;

  /// Prescriptions still with pharmacies and orders still at a pharmacy: a new answer may come, so check often.
  final int open;
}
