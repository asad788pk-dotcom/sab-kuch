import 'package:flutter/foundation.dart' show kIsWeb;

/// Build-time settings, passed with --dart-define.
///   flutter run --dart-define=API_BASE=https://api.sabkuch.pk
///   flutter run --dart-define=DEMO=true   (no server needed, fake jobs)
const _builtInApiBase = String.fromEnvironment('API_BASE', defaultValue: 'http://10.0.2.2:4000');

/// Phone test build: the login screen asks for the server address once (the owner's PC on home
/// Wi-Fi, e.g. 192.168.1.5, or later an online server like https://api.example.pk).
///   flutter build apk --dart-define=ASK_SERVER=true
const askServer = bool.fromEnvironment('ASK_SERVER');

/// Server address in use. Fixed at build time, except in an ASK_SERVER build where it is typed once.
String apiBase = _builtInApiBase;

/// True once the tester has typed a server address on this phone (ASK_SERVER builds).
bool serverChosen = false;

/// "192.168.1.5" or "192.168.1.5:4000" -> "http://192.168.1.5:4000" (home Wi-Fi test).
/// "abc.trycloudflare.com" or a pasted page link "https://abc.trycloudflare.com/apk/" -> "https://abc.trycloudflare.com"
/// (online test server). A full http(s):// address keeps its scheme; any path after the host is dropped.
String normaliseServer(String s) {
  var v = s.trim().replaceAll(RegExp(r'\s'), '');
  if (v.isEmpty) return _builtInApiBase;
  if (!v.startsWith('http://') && !v.startsWith('https://')) {
    final hostPort = v.split('/').first;
    final host = hostPort.split(':').first;
    final local = host == 'localhost' || RegExp(r'^\d{1,3}(\.\d{1,3}){3}$').hasMatch(host);
    if (local) return hostPort.contains(':') ? 'http://$hostPort' : 'http://$hostPort:4000';
    v = 'https://$v';
  }
  final u = Uri.tryParse(v);
  if (u == null || u.host.isEmpty) return v.replaceAll(RegExp(r'/+$'), '');
  return u.origin;
}
const demoMode = bool.fromEnvironment('DEMO');

/// Local testing on a laptop: rider position is simulated around Multan (like DEMO) but sent to the real API,
/// so dispatch can find the rider.  flutter build web --dart-define=SIM_GPS=true
const simGps = bool.fromEnvironment('SIM_GPS');

/// Web build opened from a phone on home Wi-Fi (http://192.168.1.5:8090/customer/): the API runs on that same
/// computer, so use its address instead of the built-in "localhost" (which on the phone means the phone itself).
/// Opened from the rented server over https: use that same address (the server routes /v1 to the API).
void useWebHostServer() {
  if (!kIsWeb || serverChosen) return;
  final page = Uri.base.host;
  final built = Uri.tryParse(apiBase)?.host ?? '';
  const local = ['localhost', '127.0.0.1'];
  if (page.isEmpty || local.contains(page) || !local.contains(built)) return;
  // Online server (https://<site>/customer/): the API sits behind the same address.
  apiBase = Uri.base.scheme == 'https' ? Uri.base.origin : 'http://$page:4000';
}
