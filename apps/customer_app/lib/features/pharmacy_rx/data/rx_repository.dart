import 'dart:convert';
import 'dart:typed_data';

import 'package:dio/dio.dart';
import 'package:flutter_core/flutter_core.dart';

import '../domain/models.dart';

/// One picked photo, already read into memory (works on mobile and web).
class RxPhoto {
  RxPhoto(this.name, this.bytes, this.mimeType);
  final String name;
  final Uint8List bytes;
  final String mimeType;
}

abstract class RxRepository {
  /// POST /prescriptions (multipart). Returns the new request id.
  /// [kind] prescription / medicine_photo need photos; medicine_list needs [items].
  Future<String> upload(List<RxPhoto> photos,
      {required double lat, required double lng, required String addressText, String? note,
      RxKind kind = RxKind.prescription, List<TypedMedicine> items = const []});

  /// GET /prescriptions/:id with AI result and any pharmacy quotations.
  Future<RxRequest> get(String id);

  /// GET /prescriptions: the last 7 days, newest first.
  Future<List<RxSummary>> mine();

  /// POST /quotations/:id/accept. Returns the new order's id.
  Future<String> accept(String quotationId, PaymentMethod method);
}

class ApiRxRepository implements RxRepository {
  ApiRxRepository(this._api);
  final ApiClient _api;

  @override
  Future<String> upload(List<RxPhoto> photos,
      {required double lat, required double lng, required String addressText, String? note,
      RxKind kind = RxKind.prescription, List<TypedMedicine> items = const []}) async {
    final form = FormData.fromMap({
      'kind': kind.api,
      if (items.isNotEmpty) 'items': jsonEncode([for (final i in items) i.toJson()]),
      'lat': '$lat',
      'lng': '$lng',
      'addressText': addressText,
      if (note != null && note.isNotEmpty) 'note': note,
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
  Future<String> accept(String quotationId, PaymentMethod method) async {
    final r = await _api.dio.post('/quotations/$quotationId/accept', data: {'paymentMethod': method.api});
    return (r.data as Map)['orderId'] as String;
  }
}
