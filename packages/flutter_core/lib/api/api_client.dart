import 'package:dio/dio.dart';

/// Thin wrapper around Dio for the SAB KUCH API (global prefix /v1).
/// [tokenProvider] returns the current access token, or null when logged out.
class ApiClient {
  ApiClient({required String baseUrl, required this.tokenProvider})
      : dio = Dio(BaseOptions(
          baseUrl: '$baseUrl/v1',
          connectTimeout: const Duration(seconds: 15),
          receiveTimeout: const Duration(seconds: 30),
        )) {
    dio.interceptors.add(InterceptorsWrapper(onRequest: (o, h) async {
      final t = await tokenProvider();
      if (t != null) o.headers['Authorization'] = 'Bearer $t';
      h.next(o);
    }));
  }

  final Dio dio;
  final Future<String?> Function() tokenProvider;
}

/// Turns any API failure into a short message a customer can read.
String friendlyError(Object e) {
  if (e is DioException) {
    if (e.type == DioExceptionType.connectionError ||
        e.type == DioExceptionType.connectionTimeout) {
      return 'Internet ya server se rabta nahi ho saka. Dobara koshish karein.';
    }
    final data = e.response?.data;
    if (data is Map && data['message'] is String) return data['message'] as String;
    return 'Kuch ghalat ho gaya (${e.response?.statusCode ?? 'network'}).';
  }
  return e.toString();
}
