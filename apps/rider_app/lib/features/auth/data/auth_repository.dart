import 'package:flutter_core/flutter_core.dart';

import '../../../app/config.dart';

/// Phone + password (or 6-digit SMS code when the server uses codes). A number that is not a rider yet sees the
/// sign-up form after login.
class RiderAuth {
  RiderAuth(this._api);
  final ApiClient _api;

  Future<OtpSent> requestOtp(String phone) async {
    if (demoMode) return OtpSent('+92${phone.replaceAll(RegExp(r'\D'), '').substring(1)}', resendAfterSec: 30);
    final r = await _api.dio.post('/auth/otp/request', data: {'phone': phone});
    return OtpSent.fromJson(r.data as Map);
  }

  Future<AuthTokens> verifyOtp(String phone, String code) async {
    if (demoMode) return const AuthTokens('demo-token', null);
    final r = await _api.dio.post('/auth/otp/verify', data: {'phone': phone, 'code': code});
    return _riderOnly(r.data as Map);
  }

  /// Mobile number + password (when the server says so in [OtpSent.usesPassword]).
  Future<AuthTokens> passwordLogin(String phone, String password) async {
    if (demoMode) return const AuthTokens('demo-token', null);
    final r = await _api.dio.post('/auth/password/login', data: {'phone': phone, 'password': password});
    return _riderOnly(r.data as Map);
  }

  /// New account by the rider themselves (server must allow self sign-up; code mode needs the SMS code).
  Future<AuthTokens> signup(String phone, String password, String fullName, {String? code}) async {
    if (demoMode) return const AuthTokens('demo-token', null);
    final r = await _api.dio.post('/auth/signup', data: {
      'phone': phone,
      'password': password,
      'fullName': fullName,
      'source': 'rider',
      if (code != null && code.isNotEmpty) 'code': code,
    });
    return _riderOnly(r.data as Map);
  }

  AuthTokens _riderOnly(Map m) {
    final role = (m['user'] as Map?)?['role'];
    if (role == 'vendor' || role == 'admin' || role == 'super_admin') {
      throw Exception(tx('This number belongs to a store/admin. Use your own separate number as a rider.', 'یہ نمبر اسٹور/ایڈمن کا ہے۔ رائیڈر کے لیے اپنا الگ نمبر استعمال کریں۔'));
    }
    return AuthTokens.fromJson(m);
  }
}
