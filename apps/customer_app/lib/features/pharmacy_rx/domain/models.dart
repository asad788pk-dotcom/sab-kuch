/// Shapes returned by GET /v1/prescriptions/:id (see prescriptions.service.ts customerView).
/// Postgres NUMERIC arrives as a string, so every number goes through [_num].
double _num(Object? v) => v == null ? 0 : (v is num ? v.toDouble() : double.tryParse('$v') ?? 0);
int? _int(Object? v) => v == null ? null : (v is num ? v.toInt() : int.tryParse('$v'));

enum RxStatus {
  uploaded, ocrProcessing, ocrDone, ocrFailed, broadcasted, quoted, accepted, expired, cancelled;

  static RxStatus parse(String s) => switch (s) {
        'uploaded' => uploaded,
        'ocr_processing' => ocrProcessing,
        'ocr_done' => ocrDone,
        'ocr_failed' => ocrFailed,
        'broadcasted' => broadcasted,
        'quoted' => quoted,
        'accepted' => accepted,
        'expired' => expired,
        _ => cancelled,
      };

  bool get isFinal => this == accepted || this == expired || this == cancelled;
}

/// How the customer asked for medicine.
enum RxKind {
  prescription('prescription', 'Nuskhay ki photo'),
  medicineList('medicine_list', 'Dawai ke naam likhein'),
  medicinePhoto('medicine_photo', 'Dabbe / pattay ki photo');

  const RxKind(this.api, this.label);
  final String api, label;

  static RxKind parse(String? s) => values.firstWhere((k) => k.api == s, orElse: () => prescription);
}

/// "Kitne din ki dawai": how much medicine the customer wants from a prescription.
/// null = the full course on the prescription. The pharmacy cannot bill more than this many days.
class SupplyChoice {
  const SupplyChoice(this.days, this.label);
  final int? days;
  final String label;

  /// One-tap choices under the prescription photo (custom days come from "Apni marzi").
  static const presets = [
    SupplyChoice(1, '1 din'),
    SupplyChoice(3, '3 din'),
    SupplyChoice(7, '7 din'),
    SupplyChoice(30, '1 mahina'),
    SupplyChoice(60, '2 mahine'),
    SupplyChoice(null, 'Poori dawai (nuskhay ke mutabiq)'),
  ];

  /// "3 din ki dawai" / "1 mahine ki dawai" / "Nuskhay ke mutabiq poori dawai".
  static String describe(int? days) {
    if (days == null) return 'Nuskhay ke mutabiq poori dawai';
    if (days % 30 == 0) return days == 30 ? '1 mahine ki dawai' : '${days ~/ 30} mahine ki dawai';
    return '$days din ki dawai';
  }
}

/// One medicine the customer typed: name + how many.
class TypedMedicine {
  TypedMedicine(this.name, this.quantity, this.unit);
  final String name;
  final int quantity;
  final String unit;
  Map<String, dynamic> toJson() => {'name': name, 'quantity': quantity, 'unit': unit};
}

class ExtractedMedicine {
  ExtractedMedicine({
    required this.rawText,
    this.brandName,
    this.genericName,
    this.strength,
    this.dose,
    this.frequency,
    this.durationDays,
    required this.confidence,
    required this.controlledSuspected,
    this.typedByCustomer = false,
    this.quantity,
    this.unit,
  });

  factory ExtractedMedicine.fromJson(Map<String, dynamic> j) => ExtractedMedicine(
        rawText: j['raw_text'] as String? ?? '',
        brandName: j['brand_name'] as String?,
        genericName: j['generic_name'] as String?,
        strength: j['strength'] as String?,
        dose: j['dose'] as String?,
        frequency: j['frequency'] as String?,
        durationDays: _int(j['duration_days']),
        confidence: _num(j['confidence']),
        controlledSuspected: j['is_controlled_suspected'] == true,
        typedByCustomer: j['source'] == 'customer_typed',
        quantity: _int(j['quantity_suggested']),
        unit: j['unit'] as String?,
      );

  final String rawText;
  final String? brandName, genericName, strength, dose, frequency;
  final int? durationDays;
  final double confidence; // 0..1
  final bool controlledSuspected;
  final bool typedByCustomer;
  final int? quantity;
  final String? unit;

  String get title => [brandName ?? genericName ?? rawText, if (strength != null) strength].join(' ');
  String get howToTake => typedByCustomer ? 'Aap ne likha: ${quantity ?? 1} ${unit ?? ''}'.trim() : [
        if (dose != null) dose,
        if (frequency != null) frequency,
        if (durationDays != null) '$durationDays din',
      ].join(' · ');
}

class Extraction {
  Extraction({required this.isPrescription, this.doctorName, required this.legibility, required this.medicines});

  factory Extraction.fromJson(Map<String, dynamic> j) => Extraction(
        isPrescription: j['is_prescription'] == true,
        doctorName: j['doctor_name'] as String?,
        legibility: j['legibility'] as String? ?? 'partial',
        medicines: [
          for (final m in (j['medicines'] as List? ?? const [])) ExtractedMedicine.fromJson(Map<String, dynamic>.from(m as Map)),
        ],
      );

  final bool isPrescription;
  final String? doctorName;
  final String legibility;
  final List<ExtractedMedicine> medicines;
}

class QuotationItem {
  QuotationItem.fromJson(Map<String, dynamic> j)
      : id = j['id'] as String?,
        name = [j['medicine_name'], if (j['strength'] != null) j['strength']].join(' '),
        quantity = _int(j['quantity']) ?? 1,
        unitLabel = j['unit_label'] as String? ?? '',
        unitPrice = _num(j['unit_price']),
        lineTotal = _num(j['line_total']),
        isSubstitute = j['is_substitute'] == true,
        isAvailable = j['is_available'] != false,
        note = j['note'] as String?;

  /// Server id of the line (null in the demo), used when the customer changes quantities.
  final String? id;
  final String name, unitLabel;
  final int quantity;
  final double unitPrice, lineTotal;
  final bool isSubstitute, isAvailable;
  final String? note;
}

class Quotation {
  Quotation.fromJson(Map<String, dynamic> j)
      : id = j['id'] as String,
        storeId = j['store_id'] as String?,
        storeName = j['store_name'] as String? ?? 'Pharmacy',
        supplyDays = _int(j['supply_days']),
        rating = j['rating_avg'] == null ? null : _num(j['rating_avg']),
        distanceM = _num(j['distance_m']),
        subtotal = _num(j['subtotal']),
        deliveryFee = _num(j['delivery_fee']),
        total = _num(j['total_amount']),
        etaMinutes = _int(j['eta_minutes']),
        note = j['pharmacist_note'] as String?,
        validUntil = DateTime.tryParse('${j['valid_until']}')?.toLocal(),
        items = [for (final i in (j['items'] as List? ?? const [])) QuotationItem.fromJson(Map<String, dynamic>.from(i as Map))];

  final String id, storeName;
  final String? storeId;
  /// Days of medicine the customer asked for (null = full course); the bill is capped to it.
  final int? supplyDays;
  final double? rating;
  final double distanceM, subtotal, deliveryFee, total;
  final int? etaMinutes;
  final String? note;
  final DateTime? validUntil;
  final List<QuotationItem> items;

  bool get hasSubstitute => items.any((i) => i.isSubstitute);
  int get missing => items.where((i) => !i.isAvailable).length;
}

class RxRequest {
  RxRequest.fromJson(Map<String, dynamic> j)
      : id = j['id'] as String,
        status = RxStatus.parse(j['status'] as String),
        kind = RxKind.parse(j['kind'] as String?),
        supplyDays = _int(j['supply_days']),
        extraction = j['ai_extracted_data'] is Map ? Extraction.fromJson(Map<String, dynamic>.from(j['ai_extracted_data'] as Map)) : null,
        expiresAt = DateTime.tryParse('${j['expires_at']}')?.toLocal(),
        aiError = j['ai_error'] as String?,
        sentToPharmacies = (j['broadcast_count'] as num?)?.toInt() ?? 0,
        aiReading = j['ai_reading'] == true,
        pharmacies = [for (final p in (j['pharmacies'] as List? ?? const [])) RxPharmacy.fromJson(Map<String, dynamic>.from(p as Map))],
        timer = j['timer'] is Map ? RxTimer.fromJson(Map<String, dynamic>.from(j['timer'] as Map)) : null,
        quotations = [for (final q in (j['quotations'] as List? ?? const [])) Quotation.fromJson(Map<String, dynamic>.from(q as Map))];

  final String id;
  final RxStatus status;
  final RxKind kind;
  /// Days of medicine asked for; null = full course on the prescription.
  final int? supplyDays;
  final Extraction? extraction;
  final String? aiError;
  /// How many pharmacies got this request (0 + expired = none nearby).
  final int sentToPharmacies;
  bool get notAPrescription => aiError == 'not_a_prescription';
  final DateTime? expiresAt;
  final List<Quotation> quotations;
  /// The AI is still reading the photo (the pharmacies already have it).
  final bool aiReading;
  /// Each pharmacy that got it and what it is doing now.
  final List<RxPharmacy> pharmacies;
  /// One live countdown for the current step, or null.
  final RxTimer? timer;
}

/// A pharmacy that got the request: waiting (to accept) | pricing | quoted | declined | missed.
class RxPharmacy {
  RxPharmacy.fromJson(Map<String, dynamic> j)
      : storeId = j['store_id'] as String? ?? '',
        name = j['store_name'] as String? ?? 'Pharmacy',
        distanceM = _int(j['distance_m']) ?? 0,
        canChat = j['can_chat'] == true,
        unread = _int(j['unread']) ?? 0,
        state = j['state'] as String? ?? 'waiting';
  final String storeId, name, state;
  final int distanceM, unread;
  /// The pharmacy accepted the request, so the customer can message it.
  final bool canChat;
  String get stateLabel => switch (state) {
        'waiting' => 'Intezar',
        'pricing' => 'Dekh rahi hai',
        'quoted' => 'Qeemat bhej di',
        'declined' => 'Dawai nahi',
        'rejected' => 'Aap ne rad kiya',
        _ => 'Jawab nahi diya',
      };
}

class RxTimer {
  RxTimer.fromJson(Map<String, dynamic> j)
      : label = j['label'] as String? ?? '',
        due = DateTime.parse('${j['due_at']}').toLocal(),
        start = DateTime.tryParse('${j['started_at']}')?.toLocal();
  final String label;
  final DateTime due;
  final DateTime? start;
}

/// One row of GET /prescriptions (the customer's recent nuskhay).
class RxSummary {
  RxSummary.fromJson(Map<String, dynamic> j)
      : id = j['id'] as String,
        status = RxStatus.parse(j['status'] as String),
        kind = RxKind.parse(j['kind'] as String?),
        createdAt = DateTime.tryParse('${j['created_at']}')?.toLocal(),
        address = j['address_text'] as String? ?? '',
        quoteCount = _int(j['quote_count']) ?? 0,
        lowestTotal = j['lowest_total'] == null ? null : _num(j['lowest_total']);

  final String id, address;
  final RxStatus status;
  final RxKind kind;
  final DateTime? createdAt;
  final int quoteCount;
  final double? lowestTotal;

  String get label => switch (status) {
        RxStatus.quoted => '$quoteCount qeemat aa gayi: dekhein aur chunein',
        RxStatus.accepted => 'Order ban gaya',
        RxStatus.expired => 'Waqt khatam, dobara bhejein',
        RxStatus.cancelled => 'Band',
        _ => 'Pharmacies ke jawab ka intezar',
      };
}

enum PaymentMethod {
  cod('COD', 'Ghar par cash'),
  jazzcash('JAZZCASH', 'JazzCash'),
  easypaisa('EASYPAISA', 'Easypaisa');

  const PaymentMethod(this.api, this.label);
  final String api, label;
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


/// One chat message about a prescription (text and/or voice).
class ChatMessage {
  ChatMessage.fromJson(Map<String, dynamic> j)
      : id = '${j['id']}',
        fromMe = j['sender'] == 'customer',
        body = j['body'] as String?,
        audioUrl = j['audio_url'] as String?,
        imageUrl = j['image_url'] as String?,
        audioSec = _int(j['audio_sec']),
        at = DateTime.tryParse('${j['created_at']}')?.toLocal() ?? DateTime.now();
  final String id;
  final bool fromMe;
  final String? body, audioUrl, imageUrl;
  final int? audioSec;
  final DateTime at;
}
