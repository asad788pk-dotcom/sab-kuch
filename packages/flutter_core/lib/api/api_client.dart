import 'dart:convert';

import 'package:dio/dio.dart';

/// Access + refresh token pair from /auth/otp/verify or /auth/refresh.
class AuthTokens {
  const AuthTokens(this.access, this.refresh);
  final String access;
  final String? refresh;
  factory AuthTokens.fromJson(Map data) => AuthTokens(data['accessToken'] as String, data['refreshToken'] as String?);
}

/// Swaps a refresh token for a new pair (the server rotates it). null when it is no longer valid.
Future<AuthTokens?> refreshTokens(String baseUrl, String refreshToken) async {
  try {
    final r = await Dio(BaseOptions(baseUrl: '$baseUrl/v1', connectTimeout: const Duration(seconds: 15)))
        .post('/auth/refresh', data: {'refreshToken': refreshToken});
    return AuthTokens.fromJson(r.data as Map);
  } on DioException {
    return null;
  }
}

/// True when the JWT's exp is less than [sec] seconds away (or unreadable).
bool _expiresWithin(String jwt, int sec) {
  try {
    final p = jwt.split('.')[1];
    final m = jsonDecode(utf8.decode(base64Url.decode(base64Url.normalize(p)))) as Map;
    final exp = (m['exp'] as num).toInt();
    final iat = (m['iat'] as num?)?.toInt() ?? exp - 3600;
    // Never more than a quarter of the token's life, so short-lived tokens don't renew on every call.
    final margin = sec < (exp - iat) ~/ 4 ? sec : (exp - iat) ~/ 4;
    return DateTime.now().millisecondsSinceEpoch ~/ 1000 > exp - margin;
  } catch (_) {
    return false;
  }
}

/// Thin wrapper around Dio for the SAB KUCH API (global prefix /v1).
/// [tokenProvider] returns the current access token, or null when logged out.
/// [onUnauthorized] is called once when a request gets 401: return a fresh access token to retry
/// the request with it, or null (the app then shows the login screen).
class ApiClient {
  ApiClient({required String baseUrl, required this.tokenProvider, this.onUnauthorized})
      : dio = Dio(BaseOptions(
          baseUrl: '$baseUrl/v1',
          connectTimeout: const Duration(seconds: 15),
          receiveTimeout: const Duration(seconds: 30),
        )) {
    dio.interceptors.add(InterceptorsWrapper(
      onRequest: (o, h) async {
        var t = await tokenProvider();
        // Renew a token that is (nearly) expired before sending, so uploads never hit a 401.
        if (t != null && onUnauthorized != null && !o.path.startsWith('/auth/') && _expiresWithin(t, 60)) {
          t = await onUnauthorized!() ?? t;
        }
        if (t != null) o.headers['Authorization'] = 'Bearer $t';
        h.next(o);
      },
      onError: (e, h) async {
        final o = e.requestOptions;
        final retryable = e.response?.statusCode == 401 && onUnauthorized != null &&
            o.extra['retried'] != true && !o.path.startsWith('/auth/');
        // A multipart body (FormData) can be sent only once, so those requests are not replayed.
        if (!retryable || o.data is FormData) {
          if (retryable) await onUnauthorized!();
          return h.next(e);
        }
        final fresh = await onUnauthorized!();
        if (fresh == null) return h.next(e);
        o.headers['Authorization'] = 'Bearer $fresh';
        o.extra['retried'] = true;
        try {
          h.resolve(await dio.fetch(o));
        } on DioException catch (e2) {
          h.next(e2);
        }
      },
    ));
  }

  final Dio dio;
  final Future<String?> Function() tokenProvider;
  final Future<String?> Function()? onUnauthorized;
}

/// English text from the server framework; never shown to a customer as is.
final _english = RegExp(
    r'^(validation failed|forbidden|not found|unauthorized|internal server error|bad request|conflict|too many requests|thrott|http \d+|cannot (get|post|put|patch|delete) )',
    caseSensitive: false);

/// Turns any API failure into a short message a customer can read.
String friendlyError(Object e) {
  if (e is DioException) {
    switch (e.type) {
      case DioExceptionType.connectionError:
      case DioExceptionType.connectionTimeout:
        return 'Internet ya server se rabta nahi ho saka. Dobara koshish karein.';
      case DioExceptionType.sendTimeout:
      case DioExceptionType.receiveTimeout:
        return 'Jawab aane mein der ho gayi. Internet check kar ke dobara koshish karein.';
      default:
        break;
    }
    final status = e.response?.statusCode ?? 0;
    final data = e.response?.data;
    final m = data is Map ? data['message'] : null;
    final msg = m is String ? m : (m is List && m.isNotEmpty ? m.join(', ') : null);
    final isAuthCall = e.requestOptions.path.contains('/auth/');
    if (status == 401 && !isAuthCall) return 'Aap ka login purana ho gaya. Dobara bhejein, ya login dobara karein.';
    if (msg != null && msg.toLowerCase().startsWith('validation failed') || (status == 400 && msg == null)) {
      return 'Jo likha hai woh poora ya theek nahi. Dobara check karein.';
    }
    if (msg != null && msg.isNotEmpty && !_english.hasMatch(msg)) return msg;
    if (status == 401) return 'Number ya password ghalat hai.';
    if (status == 403) return 'Is kaam ki ijazat nahi.';
    if (status == 404) return 'Yeh cheez nahi mili. Shayad hata di gayi. Safha taaza karein.';
    if (status == 409) return 'Yeh pehle hi badal chuka hai. Safha taaza kar ke dekhein.';
    if (status == 413) return 'Tasveer ya file bohat bari hai. Choti chunein.';
    if (status == 429) return 'Bohat zyada koshishen. Thori der baad dobara karein.';
    if (status >= 500) return 'Server abhi jawab nahi de raha. Thori der baad dobara koshish karein.';
    return 'Kuch ghalat ho gaya. Dobara koshish karein.';
  }
  final t = e.toString();
  return t.startsWith('Exception: ') ? t.substring(11) : t;
}
