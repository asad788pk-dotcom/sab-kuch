import 'dart:convert';

import 'package:dio/dio.dart';

import '../i18n/lang.dart';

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
    final r = await Dio(BaseOptions(
            baseUrl: '$baseUrl/v1', connectTimeout: const Duration(seconds: 15), headers: {'X-Lang': langCode}))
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
        // The server answers in the language the person chose (English or Urdu).
        o.headers['X-Lang'] = langCode;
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
        return tx('Could not reach the internet or the server. Please try again.', 'انٹرنیٹ یا سرور سے رابطہ نہیں ہو سکا۔ دوبارہ کوشش کریں۔');
      case DioExceptionType.sendTimeout:
      case DioExceptionType.receiveTimeout:
        return tx('The reply took too long. Check your internet and try again.', 'جواب آنے میں دیر ہو گئی۔ انٹرنیٹ چیک کر کے دوبارہ کوشش کریں۔');
      default:
        break;
    }
    final status = e.response?.statusCode ?? 0;
    final data = e.response?.data;
    final m = data is Map ? data['message'] : null;
    final msg = m is String ? m : (m is List && m.isNotEmpty ? m.join(', ') : null);
    final isAuthCall = e.requestOptions.path.contains('/auth/');
    if (status == 401 && !isAuthCall) return tx('Your login has expired. Send again, or log in again.', 'آپ کا لاگ اِن پرانا ہو گیا۔ دوبارہ بھیجیں، یا دوبارہ لاگ اِن کریں۔');
    if (msg != null && msg.toLowerCase().startsWith('validation failed') || (status == 400 && msg == null)) {
      return tx('What you entered is incomplete or not correct. Please check it again.', 'جو لکھا ہے وہ پورا یا ٹھیک نہیں۔ دوبارہ چیک کریں۔');
    }
    if (msg != null && msg.isNotEmpty && !_english.hasMatch(msg)) return msg;
    if (status == 401) return tx('The number or password is wrong.', 'نمبر یا پاس ورڈ غلط ہے۔');
    if (status == 403) return tx('You are not allowed to do this.', 'اس کام کی اجازت نہیں۔');
    if (status == 404) return tx('This was not found. It may have been removed. Refresh the page.', 'یہ چیز نہیں ملی۔ شاید ہٹا دی گئی۔ صفحہ تازہ کریں۔');
    if (status == 409) return tx('This has already changed. Refresh the page and look again.', 'یہ پہلے ہی بدل چکا ہے۔ صفحہ تازہ کر کے دیکھیں۔');
    if (status == 413) return tx('The picture or file is too large. Choose a smaller one.', 'تصویر یا فائل بہت بڑی ہے۔ چھوٹی چنیں۔');
    if (status == 429) return tx('Too many tries. Please try again in a little while.', 'بہت زیادہ کوششیں۔ تھوڑی دیر بعد دوبارہ کریں۔');
    if (status >= 500) return tx('The server is not answering right now. Please try again in a little while.', 'سرور ابھی جواب نہیں دے رہا۔ تھوڑی دیر بعد دوبارہ کوشش کریں۔');
    return tx('Something went wrong. Please try again.', 'کچھ غلط ہو گیا۔ دوبارہ کوشش کریں۔');
  }
  final t = e.toString();
  return t.startsWith('Exception: ') ? t.substring(11) : t;
}
