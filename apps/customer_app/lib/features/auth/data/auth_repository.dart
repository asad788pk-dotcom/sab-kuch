import 'package:flutter_core/flutter_core.dart';

abstract class AuthRepository {
  /// Sends a 6-digit SMS code. Returns the phone in +92 form and how long until a resend is allowed.
  Future<OtpSent> requestOtp(String phone);

  /// Checks the code and returns the access token.
  Future<String> verifyOtp(String phone, String code);
}

class ApiAuthRepository implements AuthRepository {
  ApiAuthRepository(this._api);
  final ApiClient _api;

  @override
  Future<OtpSent> requestOtp(String phone) async {
    final r = await _api.dio.post('/auth/otp/request', data: {'phone': phone});
    return OtpSent.fromJson(r.data as Map);
  }

  @override
  Future<String> verifyOtp(String phone, String code) async {
    final r = await _api.dio.post('/auth/otp/verify', data: {'phone': phone, 'code': code});
    return (r.data as Map)['accessToken'] as String;
  }
}

/// Demo mode: any 6-digit code works.
class FakeAuthRepository implements AuthRepository {
  @override
  Future<OtpSent> requestOtp(String phone) async {
    await Future<void>.delayed(const Duration(milliseconds: 500));
    final d = phone.replaceAll(RegExp(r'\D'), '');
    return OtpSent(d.startsWith('0') ? '+92${d.substring(1)}' : '+$d', resendAfterSec: 30);
  }

  @override
  Future<String> verifyOtp(String phone, String code) async {
    await Future<void>.delayed(const Duration(milliseconds: 500));
    return 'demo-token';
  }
}
