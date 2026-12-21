import 'package:latlong2/latlong.dart';
import 'package:flutter_core/flutter_core.dart';

DateTime? _t(Object? v) => v == null ? null : DateTime.tryParse('$v')?.toLocal();

double _n(Object? v) => v == null ? 0 : (v is num ? v.toDouble() : double.tryParse('$v') ?? 0);

/// dispatch.offer from the server: the rider has [ttlSec] seconds to accept.
class Offer {
  Offer.fromJson(Map<String, dynamic> j)
      : id = j['offerId'] as String,
        orderId = j['orderId'] as String,
        storeName = j['storeName'] as String? ?? 'Store',
        store = LatLng(_n(j['storeLat']), _n(j['storeLng'])),
        drop = LatLng(_n(j['dropLat']), _n(j['dropLng'])),
        distanceToStoreM = _n(j['distanceToStoreM']),
        codAmount = _n(j['codAmount']),
        riderFee = _n(j['riderFee']),
        payStoreAmount = _n(j['payStoreAmount']),
        ttlSec = (j['ttlSec'] as num?)?.toInt() ?? 30,
        receivedAt = DateTime.now();

  final String id, orderId, storeName;
  final LatLng store, drop;
  final double distanceToStoreM, codAmount, riderFee;
  /// Advance-balance rider: cash he pays the shop at pickup (0 on credit or online-paid orders).
  final double payStoreAmount;
  final int ttlSec;
  final DateTime receivedAt;

  int get secondsLeft => (ttlSec - DateTime.now().difference(receivedAt).inSeconds).clamp(0, ttlSec);
  double get tripKm => const Distance().as(LengthUnit.Meter, store, drop) / 1000;
}

/// One active job from GET /rider/jobs.
class Job {
  Job.fromJson(Map<String, dynamic> j)
      : id = j['id'] as String,
        number = '${j['order_number']}',
        status = j['status'] as String,
        paymentMethod = '${j['payment_method']}',
        total = _n(j['total_amount']),
        riderFee = _n(j['rider_fee']),
        address = j['delivery_address'] as String? ?? '',
        drop = LatLng(_n(j['drop_lat']), _n(j['drop_lng'])),
        storeName = j['store_name'] as String? ?? '',
        storeAddress = j['store_address'] as String? ?? '',
        storePhone = j['store_phone'] as String?,
        store = LatLng(_n(j['store_lat']), _n(j['store_lng'])),
        itemCount = (_n(j['item_count'])).toInt(),
        advance = j['money_mode'] == 'advance',
        payStoreAmount = _n(j['pay_store_amount']),
        companyCut = _n(j['company_cut']),
        otpTriesLeft = (5 - _n(j['delivery_otp_attempts']).toInt()).clamp(0, 5),
        timerStart = _t(j['timer_started_at']),
        timerDue = _t(j['timer_due_at']);

  final String id, number, status, paymentMethod, address, storeName, storeAddress;
  final String? storePhone;
  final double total, riderFee;
  final LatLng drop, store;
  /// Medicines in the sealed pack (0 = not sent by an older server).
  final int itemCount;
  /// Taken on advance balance: he pays the shop [payStoreAmount] in cash at pickup; [companyCut] comes off his balance.
  final bool advance;
  final double payStoreAmount, companyCut;
  /// Wrong delivery codes left before the order locks (server allows 5).
  final int otpTriesLeft;
  /// Same deadline the customer and pharmacy see for this step.
  final DateTime? timerStart, timerDue;

  bool get pickedUp => status == 'picked_up';

  /// What the rider must do before the timer runs out.
  String get timerLabel => pickedUp ? tx('Reach the customer', 'کسٹمر تک پہنچیں') : tx('Reach the shop and pick up the pack', 'دکان پہنچ کر پیک اٹھائیں');
  double get cashToCollect => paymentMethod == 'COD' ? total : 0;
}

class RiderWallet {
  RiderWallet.fromJson(Map<String, dynamic> j)
      : cashInHand = _n(j['cash_in_hand']),
        codLimit = _n(j['cod_limit']),
        balance = _n(j['balance']),
        advance = j['money_mode'] == 'advance',
        minBalance = _n(j['min_balance']),
        wasOnline = j['is_online'] == true;
  final double cashInHand, codLimit, balance;
  /// Advance (peshgi) rider: works from a prepaid balance; [minBalance] is needed to get orders.
  final bool advance;
  final double minBalance;
  bool get lowBalance => advance && balance < minBalance;
  /// The server still has this rider online (app was closed or reloaded mid-shift).
  final bool wasOnline;

  /// Credit rider: ledger balance goes negative while the rider holds COD cash that belongs to the
  /// platform and stores, so what the rider has earned is balance + cash in hand.
  double get earned => balance + cashInHand;
}

String rupees(num v) {
  final s = v.round().toString();
  final b = StringBuffer();
  for (var i = 0; i < s.length; i++) {
    if (i > 0 && (s.length - i) % 3 == 0) b.write(',');
    b.write(s[i]);
  }
  return 'Rs $b';
}
