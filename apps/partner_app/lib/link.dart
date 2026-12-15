import 'dart:convert';

import 'package:http/http.dart' as http;

/// "abc.trycloudflare.com", "https://abc.trycloudflare.com/start/" or "pharmacy.example.pk" -> "https://host".
/// A home-Wi-Fi address (192.168.x.x or localhost) keeps http and its port. Anything else -> null.
String? normaliseLink(String s) {
  var v = s.trim().replaceAll(RegExp(r'\s'), '');
  if (v.isEmpty) return null;
  if (!v.startsWith('http://') && !v.startsWith('https://')) {
    final host = v.split('/').first.split(':').first;
    final local = host == 'localhost' || RegExp(r'^\d{1,3}(\.\d{1,3}){3}$').hasMatch(host);
    v = '${local ? 'http' : 'https'}://$v';
  }
  final u = Uri.tryParse(v);
  if (u == null || u.host.isEmpty || !u.host.contains(RegExp(r'[.]|^localhost$'))) return null;
  return u.origin;
}

/// From what the shop typed, find the partner panel:
///  - the main test-server address or start page: its /links.json names the panel link;
///  - the panel link itself (or the rented server's panel address): the panel answers there, with the API at /v1.
Future<String?> findPanel(String origin, http.Client client) async {
  try {
    final r = await client.get(Uri.parse('$origin/links.json')).timeout(const Duration(seconds: 10));
    if (r.statusCode == 200) {
      final j = jsonDecode(r.body);
      final p = j is Map ? j['pharmacy'] : null;
      if (p is String && RegExp(r'^https://[a-z0-9.-]+$').hasMatch(p)) return p;
    }
  } catch (_) {/* not the main address */}
  try {
    final h = await client.get(Uri.parse('$origin/v1/health')).timeout(const Duration(seconds: 10));
    final login = await client.get(Uri.parse('$origin/login/')).timeout(const Duration(seconds: 10));
    if (h.statusCode == 200 && login.statusCode == 200 && login.body.contains('SAB KUCH')) return origin;
  } catch (_) {/* nothing there */}
  return null;
}

/// Pages of the panel itself stay in the app; everything else opens in the phone's browser or app.
bool isPanelPage(Uri u, Uri home) =>
    (u.scheme == 'about' || u.scheme == 'blob' || u.scheme == 'data') ||
    ((u.scheme == 'https' || u.scheme == 'http') && u.host == home.host && u.port == home.port);

/// A safe file name for a sheet the panel hands over ("hisaab_2026-12-01_2026-12-15.csv").
String safeFileName(String s) {
  final n = s.replaceAll(RegExp(r'[^A-Za-z0-9._-]'), '_');
  final cut = n.length > 80 ? n.substring(n.length - 80) : n;
  return cut.isEmpty || cut.startsWith('.') ? 'sheet.csv' : cut;
}
