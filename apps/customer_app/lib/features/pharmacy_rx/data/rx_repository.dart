import 'dart:convert';
import 'dart:typed_data';

import 'package:dio/dio.dart';
import 'package:flutter_core/flutter_core.dart';

import '../../alerts/waiting_answer.dart';
import '../domain/models.dart';

/// One picked photo, already read into memory (works on mobile and web).
class RxPhoto {
  RxPhoto(this.name, this.bytes, this.mimeType);
  final String name;
  final Uint8List bytes;
  final String mimeType;
}

/// What the AI said about one photo before it is sent (POST /prescriptions/check).
class PhotoCheck {
  const PhotoCheck({required this.checkId, required this.ok, required this.checked, this.message});
  /// Send this id with the request instead of the photo again.
  final String checkId;
  /// false: blurred, dark, cut off... [message] says in simple words how to take it again.
  final bool ok;
  /// false when the AI could not be reached: the photo is accepted without a check.
  final bool checked;
  final String? message;

  factory PhotoCheck.fromJson(Map<String, dynamic> j) => PhotoCheck(
        checkId: j['checkId'] as String,
        ok: j['ok'] == true,
        checked: j['checked'] == true,
        message: j['message'] as String?,
      );
}

abstract class RxRepository {
  /// POST /prescriptions/check: the AI reads one photo now and says if it can be read.
  /// A good photo's reading is kept, so the pharmacy gets it at once when the request is sent.
  Future<PhotoCheck> checkPhoto(RxPhoto photo, RxKind kind);

  /// POST /prescriptions (multipart). Returns the new request id.
  /// [kind] prescription / medicine_photo need photos; medicine_list needs [items].
  /// [supplyDays]: how many days of medicine (null = full course); the pharmacy can't bill more than that.
  /// [checkIds]: photos already sent with [checkPhoto] (sent by id, not again).
  Future<String> upload(List<RxPhoto> photos,
      {required double lat, required double lng, required String addressText, String? note,
      RxKind kind = RxKind.prescription, List<TypedMedicine> items = const [], int? supplyDays,
      List<String> checkIds = const []});

  /// GET /prescriptions/:id with AI result and any pharmacy quotations.
  Future<RxRequest> get(String id);

  /// GET /prescriptions: the last 7 days, newest first.
  Future<List<RxSummary>> mine();

  /// POST /quotations/:id/accept. Returns the new order's id.
  /// [quantities]: the customer's changes to the bill (line id -> quantity, 0 = remove).
  Future<String> accept(String quotationId, PaymentMethod method, {Map<String, int> quantities = const {}});

  /// POST /quotations/:id/reject: "Rad karein", no to this one pharmacy's bill.
  Future<void> reject(String quotationId);

  /// GET /me/waiting-answers: bills and bill changes still waiting for the customer's yes or no.
  Future<WaitingAnswers> waiting();

  /// Chat with one pharmacy about this prescription.
  Future<List<ChatMessage>> chat(String requestId, String storeId);
  Future<ChatMessage> say(String requestId, String storeId, {String? text, Uint8List? audio, String? audioMime, int? audioSec, RxPhoto? photo});
}

class ApiRxRepository implements RxRepository {
  ApiRxRepository(this._api);
  final ApiClient _api;

  @override
  Future<PhotoCheck> checkPhoto(RxPhoto photo, RxKind kind) async {
    final form = FormData.fromMap({
      'kind': kind.api,
      'image': MultipartFile.fromBytes(photo.bytes, filename: photo.name, contentType: DioMediaType.parse(photo.mimeType)),
    });
    // The AI can take a while on a slow day: wait longer than usual before giving up.
    final r = await _api.dio.post('/prescriptions/check', data: form,
        options: Options(receiveTimeout: const Duration(seconds: 90), sendTimeout: const Duration(seconds: 60)));
    return PhotoCheck.fromJson(Map<String, dynamic>.from(r.data as Map));
  }

  @override
  Future<String> upload(List<RxPhoto> photos,
      {required double lat, required double lng, required String addressText, String? note,
      RxKind kind = RxKind.prescription, List<TypedMedicine> items = const [], int? supplyDays,
      List<String> checkIds = const []}) async {
    final form = FormData.fromMap({
      'kind': kind.api,
      if (checkIds.isNotEmpty) 'checkIds': jsonEncode(checkIds),
      if (items.isNotEmpty) 'items': jsonEncode([for (final i in items) i.toJson()]),
      'lat': '$lat',
      'lng': '$lng',
      'addressText': addressText,
      if (note != null && note.isNotEmpty) 'note': note,
      if (supplyDays != null) 'supplyDays': '$supplyDays',
      'images': [
        for (final p in photos)
          MultipartFile.fromBytes(p.bytes, filename: p.name, contentType: DioMediaType.parse(p.mimeType)),
      ],
    });
    final r = await _api.dio.post('/prescriptions', data: form);
    return (r.data as Map)['id'] as String;
  }

  @override
  Future<RxRequest> get(String id) async {
    final r = await _api.dio.get('/prescriptions/$id');
    return RxRequest.fromJson(Map<String, dynamic>.from(r.data as Map));
  }

  @override
  Future<List<RxSummary>> mine() async {
    final r = await _api.dio.get('/prescriptions');
    return [for (final x in r.data as List) RxSummary.fromJson(Map<String, dynamic>.from(x as Map))];
  }

  @override
  Future<String> accept(String quotationId, PaymentMethod method, {Map<String, int> quantities = const {}}) async {
    final r = await _api.dio.post('/quotations/$quotationId/accept', data: {
      'paymentMethod': method.api,
      if (quantities.isNotEmpty) 'items': [for (final e in quantities.entries) {'id': e.key, 'quantity': e.value}],
    });
    return (r.data as Map)['orderId'] as String;
  }

  @override
  Future<void> reject(String quotationId) => _api.dio.post('/quotations/$quotationId/reject');

  @override
  Future<WaitingAnswers> waiting() async {
    final r = await _api.dio.get('/me/waiting-answers');
    return WaitingAnswers.fromJson(Map<String, dynamic>.from(r.data as Map));
  }

  @override
  Future<List<ChatMessage>> chat(String requestId, String storeId) async {
    final r = await _api.dio.get('/prescriptions/$requestId/chat/$storeId');
    return [for (final x in r.data as List) ChatMessage.fromJson(Map<String, dynamic>.from(x as Map))];
  }

  @override
  Future<ChatMessage> say(String requestId, String storeId, {String? text, Uint8List? audio, String? audioMime, int? audioSec, RxPhoto? photo}) async {
    final form = FormData.fromMap({
      if (text != null && text.isNotEmpty) 'body': text,
      if (audio != null) ...{
        'audioSec': '${audioSec ?? 0}',
        'audio': MultipartFile.fromBytes(audio, filename: audioMime == 'audio/webm' ? 'voice.webm' : 'voice.m4a', contentType: DioMediaType.parse(audioMime ?? 'audio/mp4')),
      },
      if (photo != null) 'photo': MultipartFile.fromBytes(photo.bytes, filename: photo.name, contentType: DioMediaType.parse(photo.mimeType)),
    });
    final r = await _api.dio.post('/prescriptions/$requestId/chat/$storeId', data: form);
    return ChatMessage.fromJson(Map<String, dynamic>.from(r.data as Map));
  }
}
