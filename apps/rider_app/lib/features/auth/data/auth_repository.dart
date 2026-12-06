import 'package:flutter_core/flutter_core.dart';

import '../../../app/config.dart';

/// Phone + 6-digit SMS code. Only accounts registered as riders may log in here.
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
    if ((m['user'] as Map?)?['riderId'] == null) {
      throw Exception('Yeh number rider ke tor par register nahi. SAB KUCH office se rabta karein.');
    }
    return AuthTokens.fromJson(m);
  }
}
