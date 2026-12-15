import 'package:flutter/foundation.dart' show kIsWeb;
import 'package:flutter_core/flutter_core.dart';

abstract class AuthRepository {
  /// Sends a 6-digit SMS code. Returns the phone in +92 form and how long until a resend is allowed.
  Future<OtpSent> requestOtp(String phone);

  /// Checks the code and returns the access + refresh tokens.
  Future<AuthTokens> verifyOtp(String phone, String code);

  /// Mobile number + password (when the server says so in [OtpSent.usesPassword]).
  Future<AuthTokens> passwordLogin(String phone, String password);

  /// New account: name + number + own password (number + password servers). Fails with 409 if the number has one.
  Future<AuthTokens> signup(String phone, String password, String fullName);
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
  Future<AuthTokens> verifyOtp(String phone, String code) async {
    final r = await _api.dio.post('/auth/otp/verify', data: {'phone': phone, 'code': code});
    return AuthTokens.fromJson(r.data as Map);
  }

  @override
  Future<AuthTokens> passwordLogin(String phone, String password) async {
    final r = await _api.dio.post('/auth/password/login', data: {'phone': phone, 'password': password});
    return AuthTokens.fromJson(r.data as Map);
  }

  @override
  Future<AuthTokens> signup(String phone, String password, String fullName) async {
    final r = await _api.dio.post('/auth/signup', data: {
      'phone': phone,
      'password': password,
      'fullName': fullName,
      'source': kIsWeb ? 'web' : 'app',
    });
    return AuthTokens.fromJson(r.data as Map);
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
  Future<AuthTokens> verifyOtp(String phone, String code) async {
    await Future<void>.delayed(const Duration(milliseconds: 500));
    return const AuthTokens('demo-token', null);
  }

  @override
  Future<AuthTokens> passwordLogin(String phone, String password) => verifyOtp(phone, password);

  @override
  Future<AuthTokens> signup(String phone, String password, String fullName) => verifyOtp(phone, password);
}
