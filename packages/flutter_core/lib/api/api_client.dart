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

/// Turns any API failure into a short message a customer can read.
String friendlyError(Object e) {
  if (e is DioException) {
    if (e.type == DioExceptionType.connectionError ||
        e.type == DioExceptionType.connectionTimeout) {
      return 'Internet ya server se rabta nahi ho saka. Dobara koshish karein.';
    }
    final data = e.response?.data;
    final msg = data is Map && data['message'] is String ? data['message'] as String : null;
    final isAuthCall = e.requestOptions.path.contains('/auth/');
    if (e.response?.statusCode == 401 && !isAuthCall) return 'Aap ka login purana ho gaya. Dobara bhejein, ya login dobara karein.';
    if (msg == 'Validation failed') return 'Jo likha hai woh poora ya theek nahi. Dobara check karein.';
    if (msg != null) return msg;
    return 'Kuch ghalat ho gaya (${e.response?.statusCode ?? 'network'}).';
  }
  final t = e.toString();
  return t.startsWith('Exception: ') ? t.substring(11) : t;
}
