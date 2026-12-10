import 'package:flutter_core/flutter_core.dart';

import '../../../app/config.dart';

/// Phone + 6-digit SMS code. A number that is not a rider yet sees the sign-up form after login.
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
    final m = r.data as Map;
    final role = (m['user'] as Map?)?['role'];
    if (role == 'vendor' || role == 'admin' || role == 'super_admin') {
      throw Exception('Yeh number store/admin ka hai. Rider ke liye apna alag number use karein.');
    }
    return AuthTokens.fromJson(m);
  }
}
