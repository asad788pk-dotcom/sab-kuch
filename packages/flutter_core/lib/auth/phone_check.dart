import 'package:dio/dio.dart';
import '../i18n/lang.dart';

/// Pakistani mobile number check on the phone itself, so a short or long number gets a clear message
/// at once (the server checks again). Accepts 03xxxxxxxxx, 923xxxxxxxxx and +923xxxxxxxxx.
String? phoneProblem(String input) {
  final d = input.replaceAll(RegExp(r'\D'), '');
  final local = d.startsWith('92') ? '0${d.substring(2)}' : d;
  if (RegExp(r'^03\d{9}$').hasMatch(local)) return null;
  if (local.isEmpty) return tx('Enter a mobile number, e.g. 03001234567.', 'موبائل نمبر لکھیں، جیسے 03001234567۔');
  if (!local.startsWith('03')) return tx('The number starts with 03, e.g. 03001234567.', 'نمبر 03 سے شروع ہوتا ہے، جیسے 03001234567۔');
  return tx('The number has 11 digits (e.g. 03001234567). You have entered ${local.length}.', 'نمبر 11 ہندسوں کا ہوتا ہے (جیسے 03001234567)۔ آپ نے ${local.length} لکھے ہیں۔');
}

/// Small counter under the number field: "7 / 11".
String? phoneCounter(String input) {
  final d = input.replaceAll(RegExp(r'\D'), '');
  if (d.isEmpty || d.startsWith('92')) return null;
  return d.length == 11 ? null : tx('${d.length} / 11 digits', '${d.length} / 11 ہندسے');
}

/// Quick check (5 s) that a SAB KUCH server answers at [base], used before the first login on the
/// phone test build so a wrong address gives a clear message instead of a long wait.
Future<bool> serverReachable(String base) async {
  try {
    final r = await Dio(BaseOptions(connectTimeout: const Duration(seconds: 5), receiveTimeout: const Duration(seconds: 5)))
        .get<dynamic>('$base/v1/health');
    return r.statusCode == 200;
  } catch (_) {
    return false;
  }
}
