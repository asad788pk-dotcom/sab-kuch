import 'dart:typed_data';

import '../../alerts/waiting_answer.dart';
import '../domain/models.dart';
import 'rx_repository.dart';

/// Demo mode: plays the whole prescription journey on a timer, no server needed.
/// 0-3s AI reading, 3-6s AI done, 6-10s sent to pharmacies, 10s+ quotations arrive.
class FakeRxRepository implements RxRepository {
  final _started = <String, DateTime>{};
  String? _acceptedId;
  final _rejected = <String>{};

  /// Demo: every photo reads fine after a short wait.
  @override
  Future<PhotoCheck> checkPhoto(RxPhoto photo, RxKind kind) async {
    await Future<void>.delayed(const Duration(milliseconds: 1200));
    return PhotoCheck(checkId: 'demo-check-${DateTime.now().microsecondsSinceEpoch}', ok: true, checked: true);
  }

  @override
  Future<String> upload(List<RxPhoto> photos,
      {required double lat, required double lng, required String addressText, String? note,
      RxKind kind = RxKind.prescription, List<TypedMedicine> items = const [], int? supplyDays,
      List<String> checkIds = const []}) async {
    await Future<void>.delayed(const Duration(milliseconds: 900));
    final id = 'demo-${DateTime.now().millisecondsSinceEpoch}';
    _started[id] = DateTime.now();
    return id;
  }

  @override
  Future<RxRequest> get(String id) async {
    final s = DateTime.now().difference(_started[id] ?? DateTime.now()).inSeconds;
    final status = _acceptedId != null
        ? 'accepted'
        : s < 3 ? 'ocr_processing' : s < 6 ? 'ocr_done' : s < 10 ? 'broadcasted' : 'quoted';
    return RxRequest.fromJson({
      'id': id,
      'status': status,
      'expires_at': DateTime.now().add(const Duration(minutes: 28)).toIso8601String(),
      'ai_extracted_data': s < 3 ? null : _extraction,
      'quotations': s < 10 ? [] : [for (final q in (s < 14 ? [_quotes.first] : _quotes)) if (!_rejected.contains(q['id'])) q],
    });
  }

  @override
  Future<List<RxSummary>> mine() async => [
        for (final e in _started.entries)
          RxSummary.fromJson({
            'id': e.key,
            'status': _acceptedId != null ? 'accepted' : 'quoted',
            'created_at': e.value.toIso8601String(),
            'address_text': 'Gulgasht Colony',
            'quote_count': 3,
          }),
      ];

  @override
  Future<List<ChatMessage>> chat(String requestId, String storeId) async => _chat;
  final List<ChatMessage> _chat = [];

  @override
  Future<ChatMessage> say(String requestId, String storeId, {String? text, Uint8List? audio, String? audioMime, int? audioSec, RxPhoto? photo}) async {
    final m = ChatMessage.fromJson({'id': '${_chat.length + 1}', 'sender': 'customer', 'body': text, 'audio_sec': audioSec, 'created_at': DateTime.now().toIso8601String()});
    _chat.add(m);
    return m;
  }

  @override
  Future<String> accept(String quotationId, PaymentMethod method, {Map<String, int> quantities = const {}}) async {
    await Future<void>.delayed(const Duration(milliseconds: 900));
    _acceptedId = quotationId;
    return 'demo-order';
  }

  @override
  Future<void> reject(String quotationId) async => _rejected.add(quotationId);

  /// Demo: the sample bills ring like real ones until one is ordered or each is said no to.
  @override
  Future<WaitingAnswers> waiting() async {
    if (_acceptedId != null || _started.isEmpty) return const WaitingAnswers.none();
    final e = _started.entries.last;
    final s = DateTime.now().difference(e.value).inSeconds;
    if (s < 10) return const WaitingAnswers([], open: 1);
    return WaitingAnswers([
      for (final q in (s < 14 ? [_quotes.first] : _quotes))
        if (!_rejected.contains(q['id']))
          WaitingAnswer.quote(
              id: q['id'] as String,
              requestId: e.key,
              storeName: q['store_name'] as String,
              total: double.parse(q['total_amount'] as String)),
    ], open: 1);
  }

  static const _extraction = {
    'is_prescription': true,
    'doctor_name': 'Dr. Imran Qureshi',
    'legibility': 'partial',
    'medicines': [
      {'raw_text': 'Augmentin 625 1x2 x5d', 'brand_name': 'Augmentin', 'strength': '625mg', 'dose': '1 tablet', 'frequency': 'twice a day', 'duration_days': 5, 'confidence': 0.96, 'is_controlled_suspected': false},
      {'raw_text': 'Panadol 500 SOS', 'brand_name': 'Panadol', 'strength': '500mg', 'dose': '1 tablet', 'frequency': 'if there is fever', 'confidence': 0.98, 'is_controlled_suspected': false},
      {'raw_text': 'Risek 20 1 OD a/c', 'brand_name': 'Risek', 'strength': '20mg', 'dose': '1 capsule', 'frequency': 'before breakfast', 'duration_days': 14, 'confidence': 0.71, 'is_controlled_suspected': false},
    ],
  };

  static final _quotes = [
    {
      'id': 'q-ali', 'store_name': 'Ali Medical Store', 'rating_avg': '4.7', 'distance_m': 1800,
      'subtotal': '1166', 'delivery_fee': '100', 'total_amount': '1266', 'eta_minutes': 35,
      'pharmacist_note': 'Gave Omeprazole 20mg instead of Risek (same medicine, cheaper).',
      'valid_until': DateTime.now().add(const Duration(minutes: 30)).toIso8601String(),
      'items': [
        {'medicine_name': 'Augmentin', 'strength': '625mg', 'quantity': 10, 'unit_label': 'goli', 'unit_price': '62', 'line_total': '620', 'is_substitute': false, 'is_available': true},
        {'medicine_name': 'Panadol', 'strength': '500mg', 'quantity': 10, 'unit_label': 'goli', 'unit_price': '3.5', 'line_total': '35', 'is_substitute': false, 'is_available': true},
        {'medicine_name': 'Omeprazole', 'strength': '20mg', 'quantity': 14, 'unit_label': 'capsule', 'unit_price': '36.5', 'line_total': '511', 'is_substitute': true, 'is_available': true},
      ],
    },
    {
      'id': 'q-shifa', 'store_name': 'Shifa Pharmacy', 'rating_avg': '4.9', 'distance_m': 3100,
      'subtotal': '1316', 'delivery_fee': '120', 'total_amount': '1436', 'eta_minutes': 50,
      'valid_until': DateTime.now().add(const Duration(minutes: 30)).toIso8601String(),
      'items': [
        {'medicine_name': 'Augmentin', 'strength': '625mg', 'quantity': 10, 'unit_label': 'goli', 'unit_price': '62', 'line_total': '620', 'is_substitute': false, 'is_available': true},
        {'medicine_name': 'Panadol', 'strength': '500mg', 'quantity': 10, 'unit_label': 'goli', 'unit_price': '3.5', 'line_total': '35', 'is_substitute': false, 'is_available': true},
        {'medicine_name': 'Risek', 'strength': '20mg', 'quantity': 14, 'unit_label': 'capsule', 'unit_price': '47.2', 'line_total': '661', 'is_substitute': false, 'is_available': true},
      ],
    },
  ];
}
