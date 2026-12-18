import 'package:dio/dio.dart';

/// True only on a test server that lists [phone] among its test accounts (GET /v1/test/accounts answers 404 on a
/// live server). A ...?test= link for any other number, or on a live server, must not log anyone in: an attacker
/// could send a link that silently signs the victim into the attacker's own account.
Future<bool> isTestAccount(String apiBase, String phone) async {
  final dio = Dio(BaseOptions(connectTimeout: const Duration(seconds: 8), receiveTimeout: const Duration(seconds: 8)));
  try {
    final r = await dio.get<dynamic>('$apiBase/v1/test/accounts');
    final list = r.data is Map ? r.data['accounts'] : null;
    if (list is! List) return false;
    final local = phone.replaceFirst(RegExp(r'^\+92'), '0');
    return list.any((e) => e is Map && e['phone'] == local);
  } catch (_) {
    return false;
  }
}

/// Test servers only (the local-test "Test accounts" page opens an app with ...?test=03000001003):
/// the code or password for that test number, so the app logs in by itself.
///  - Home test (codes, DEV_OTP_INBOX): the code the server just made for it, from /v1/auth/dev/otp.
///  - Internet test (number + password): the test password from the start page's /links.json, else 786786.
/// null when it can't be found: the login screen then waits for the person as usual.
Future<String?> testLoginSecret(String apiBase, String phone, {required bool usesPassword}) async {
  if (!await isTestAccount(apiBase, phone)) return null;
  final dio = Dio(BaseOptions(connectTimeout: const Duration(seconds: 8), receiveTimeout: const Duration(seconds: 8)));
  if (usesPassword) {
    try {
      final r = await dio.get<dynamic>(Uri.base.resolve('/links.json').toString());
      final pw = (r.data is Map ? r.data['password'] : null) as String?;
      if (pw != null && RegExp(r'^\S{6,40}$').hasMatch(pw)) return pw;
    } catch (_) {/* home Wi-Fi page or no start page: the usual test password */}
    return '786786';
  }
  final want = phone.replaceFirst(RegExp(r'^0'), '+92');
  for (var i = 0; i < 6; i++) {
    try {
      final r = await dio.get<dynamic>('$apiBase/v1/auth/dev/otp');
      final list = r.data is List ? r.data as List : const [];
      for (final e in list.reversed) {
        if (e is Map && (e['phone'] == want || e['phone'] == phone)) return e['code'] as String?;
      }
    } catch (_) {
      return null; // no code inbox on this server
    }
    await Future<void>.delayed(const Duration(milliseconds: 500));
  }
  return null;
}
