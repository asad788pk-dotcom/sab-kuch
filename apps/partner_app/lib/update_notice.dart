// Same as packages/flutter_core/lib/widgets/update_notice.dart, without dio (this app doesn't use flutter_core).
import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:http/http.dart' as http;
import 'package:url_launcher/url_launcher.dart';

import 'lang.dart';

/// Build number baked in by .github/workflows/phone-test-apks.yml (--dart-define=BUILD_NO=RUN_NUMBER).
/// 0 means a local or web build: no update check.
const int appBuildNo = int.fromEnvironment('BUILD_NO');

/// The public GitHub repository whose newest release holds the test APKs.
const String _updateRepo = String.fromEnvironment('UPDATE_REPO', defaultValue: 'asad788pk-dotcom/sab-kuch');

/// The fixed link that always gives the newest APK (same link for every update).
String latestApkLink(String asset) => 'https://github.com/$_updateRepo/releases/latest/download/$asset';

/// Wraps the app. On an Android test build it looks once, at start, for a newer APK on the fixed link,
/// and if there is one shows a small card at the bottom: "Naya version aa gaya hai" with an Update button
/// that opens the download in the browser. Any network trouble is silent: the app works as before.
class UpdateNotice extends StatefulWidget {
  const UpdateNotice({super.key, required this.asset, required this.child});

  /// File name in the release, e.g. SAB-KUCH-customer.apk.
  final String asset;
  final Widget? child;

  @override
  State<UpdateNotice> createState() => _UpdateNoticeState();
}

class _UpdateNoticeState extends State<UpdateNotice> {
  String? _url;
  bool _hidden = false;

  @override
  void initState() {
    super.initState();
    if (!kIsWeb && appBuildNo > 0 && defaultTargetPlatform == TargetPlatform.android) _check();
  }

  Future<void> _check() async {
    try {
      final r = await http
          .get(Uri.parse('https://api.github.com/repos/$_updateRepo/releases/latest'), headers: {'Accept': 'application/vnd.github+json'})
          .timeout(const Duration(seconds: 8));
      if (r.statusCode != 200) return;
      final data = (jsonDecode(r.body) as Map?)?.cast<String, dynamic>() ?? const <String, dynamic>{};
      final tag = data['tag_name'] as String? ?? '';
      final latest = int.tryParse(RegExp(r'^apk-(\d+)$').firstMatch(tag)?.group(1) ?? '');
      if (latest == null || latest <= appBuildNo) return;
      final assets = (data['assets'] as List? ?? const []).whereType<Map>();
      if (!assets.any((a) => a['name'] == widget.asset)) return;
      if (mounted) setState(() => _url = 'https://github.com/$_updateRepo/releases/download/$tag/${widget.asset}');
    } catch (_) {
      // No internet or GitHub not reachable: try again next time the app starts.
    }
  }

  @override
  Widget build(BuildContext context) {
    final child = widget.child ?? const SizedBox.shrink();
    final url = _url;
    if (url == null || _hidden) return child;
    return Stack(
      children: [
        child,
        Positioned(
          left: 12,
          right: 12,
          bottom: 12,
          child: SafeArea(
            child: Material(
              elevation: 6,
              color: const Color(0xFF1B5E20),
              borderRadius: BorderRadius.circular(14),
              child: Padding(
                padding: const EdgeInsets.fromLTRB(14, 10, 6, 10),
                child: Row(
                  children: [
                    Expanded(
                      child: Text(
                        tx('A new version is available. Tap Update.', 'نیا ورژن آ گیا ہے۔ اپڈیٹ دبائیں۔'),
                        style: TextStyle(color: Colors.white, fontSize: 14),
                      ),
                    ),
                    TextButton(
                      onPressed: () => setState(() => _hidden = true),
                      child: Text(tx('Later', 'بعد میں'), style: TextStyle(color: Colors.white70)),
                    ),
                    FilledButton(
                      style: FilledButton.styleFrom(backgroundColor: Colors.white, foregroundColor: const Color(0xFF1B5E20)),
                      onPressed: () => launchUrl(Uri.parse(url), mode: LaunchMode.externalApplication),
                      child: Text(tx('Update', 'اپڈیٹ')),
                    ),
                  ],
                ),
              ),
            ),
          ),
        ),
      ],
    );
  }
}
