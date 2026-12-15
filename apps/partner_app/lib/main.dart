import 'dart:convert';
import 'dart:io';

import 'package:file_picker/file_picker.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'update_notice.dart';
import 'package:http/http.dart' as http;
import 'package:image_picker/image_picker.dart';
import 'package:path_provider/path_provider.dart';
import 'package:permission_handler/permission_handler.dart';
import 'package:share_plus/share_plus.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:url_launcher/url_launcher.dart';
import 'package:webview_flutter/webview_flutter.dart';
import 'package:webview_flutter_android/webview_flutter_android.dart';

import 'link.dart';

/// SAB KUCH partner app (shops, pharmacies, services) for Android.
/// It opens the same partner panel the shop uses on a computer, so the same number + password, the same orders,
/// catalog, photos and accounts. The panel link is typed once (the start page shows it) and kept on this phone.
/// What a phone browser would do by itself, the app does here: camera / gallery / file for uploads, location on
/// the registration form, a sound for new work, links to other sites and printable bills in the phone's browser,
/// and sheets (CSV) through Android's share menu.
void main() {
  WidgetsFlutterBinding.ensureInitialized();
  runApp(const PartnerApp());
}

const _plum = Color(0xFF241A3A);
const _prefKey = 'panelLink';

class PartnerApp extends StatelessWidget {
  const PartnerApp({super.key});

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'SAB KUCH Partner',
      debugShowCheckedModeBanner: false,
      theme: ThemeData(colorSchemeSeed: _plum, useMaterial3: true),
      builder: (context, child) => UpdateNotice(asset: 'SAB-KUCH-partner.apk', child: child),
      home: const _Start(),
    );
  }
}

/// Opens the saved panel, or asks for the link the first time.
class _Start extends StatefulWidget {
  const _Start();

  @override
  State<_Start> createState() => _StartState();
}

class _StartState extends State<_Start> {
  String? _link;
  bool _loaded = false;

  @override
  void initState() {
    super.initState();
    SharedPreferences.getInstance().then((p) => setState(() {
          _link = p.getString(_prefKey);
          _loaded = true;
        }));
  }

  Future<void> _set(String? link) async {
    final p = await SharedPreferences.getInstance();
    if (link == null) {
      await p.remove(_prefKey);
    } else {
      await p.setString(_prefKey, link);
    }
    setState(() => _link = link);
  }

  @override
  Widget build(BuildContext context) {
    if (!_loaded) return const Scaffold(body: Center(child: CircularProgressIndicator()));
    final link = _link;
    if (link == null) return _LinkScreen(onDone: _set);
    return _Panel(key: ValueKey(link), link: link, onChangeLink: () => _set(null));
  }
}

/// First start: "Dukaan panel ka link". The shop can paste the panel link, the main test-server address or the
/// start page link; the app finds the panel from it.
class _LinkScreen extends StatefulWidget {
  const _LinkScreen({required this.onDone});
  final Future<void> Function(String) onDone;

  @override
  State<_LinkScreen> createState() => _LinkScreenState();
}

class _LinkScreenState extends State<_LinkScreen> {
  final _c = TextEditingController();
  String? _err;
  bool _busy = false;

  Future<void> _go() async {
    final origin = normaliseLink(_c.text);
    if (origin == null) {
      setState(() => _err = 'Link sahi nahi. Jaise: https://abc.trycloudflare.com');
      return;
    }
    setState(() {
      _busy = true;
      _err = null;
    });
    final panel = await findPanel(origin, http.Client());
    if (!mounted) return;
    if (panel == null) {
      setState(() {
        _busy = false;
        _err = 'Is link par SAB KUCH ka panel nahi mila. Internet check karein, ya start page se "Dukaan, pharmacy ya service" wala link dobara copy karein.';
      });
      return;
    }
    await widget.onDone(panel);
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: _plum,
      body: SafeArea(
        child: Center(
          child: SingleChildScrollView(
            padding: const EdgeInsets.all(20),
            child: Card(
              child: Padding(
                padding: const EdgeInsets.all(20),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    const Text('SAB KUCH Partner', style: TextStyle(fontSize: 24, fontWeight: FontWeight.w800)),
                    const SizedBox(height: 4),
                    const Text('Dukaan, pharmacy aur service walon ki app'),
                    const SizedBox(height: 18),
                    const Text('Panel ka link likhein (sirf pehli baar)', style: TextStyle(fontWeight: FontWeight.w700)),
                    const SizedBox(height: 6),
                    const Text('Yeh link start page par "Dukaan, pharmacy ya service walay" ke neeche hai. Server ka address bhi chalega.',
                        style: TextStyle(color: Colors.black54)),
                    const SizedBox(height: 10),
                    TextField(
                      controller: _c,
                      keyboardType: TextInputType.url,
                      autocorrect: false,
                      textInputAction: TextInputAction.go,
                      onSubmitted: (_) => _busy ? null : _go(),
                      decoration: const InputDecoration(border: OutlineInputBorder(), hintText: 'https://...'),
                    ),
                    if (_err != null) ...[
                      const SizedBox(height: 8),
                      Text(_err!, style: const TextStyle(color: Colors.red)),
                    ],
                    const SizedBox(height: 14),
                    FilledButton(
                      style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(50), backgroundColor: _plum),
                      onPressed: _busy ? null : _go,
                      child: Text(_busy ? 'Check ho raha hai...' : 'Kholein'),
                    ),
                    const SizedBox(height: 10),
                    const Text('Login wohi: dukaan ka mobile number aur password, jo computer par hai.',
                        style: TextStyle(color: Colors.black54, fontSize: 13)),
                  ],
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class _Panel extends StatefulWidget {
  const _Panel({super.key, required this.link, required this.onChangeLink});
  final String link;
  final VoidCallback onChangeLink;

  @override
  State<_Panel> createState() => _PanelState();
}

class _PanelState extends State<_Panel> {
  late final WebViewController _web;
  late final Uri _home = Uri.parse(widget.link);
  int _progress = 0;
  String? _error;

  @override
  void initState() {
    super.initState();
    _web = WebViewController(onPermissionRequest: _permission)
      ..setJavaScriptMode(JavaScriptMode.unrestricted)
      ..setBackgroundColor(Colors.white)
      ..addJavaScriptChannel('SKApp', onMessageReceived: (m) => _fromPanel(m.message))
      ..setNavigationDelegate(NavigationDelegate(
        onProgress: (p) => setState(() => _progress = p),
        onPageStarted: (_) => setState(() => _error = null),
        onNavigationRequest: (r) {
          final u = Uri.tryParse(r.url);
          if (u == null) return NavigationDecision.prevent;
          if (isPanelPage(u, _home)) return NavigationDecision.navigate;
          // Anything else (maps, a link in a chat, a bill, WhatsApp, a phone number) opens outside the app.
          if (const ['http', 'https', 'tel', 'mailto', 'whatsapp', 'geo'].contains(u.scheme)) {
            launchUrl(u, mode: LaunchMode.externalApplication);
          }
          return NavigationDecision.prevent;
        },
        onWebResourceError: (e) {
          if (e.isForMainFrame ?? true) {
            setState(() => _error = 'Panel nahi khula. Internet ya server check karein.');
          }
        },
      ));
    final android = _web.platform;
    if (android is AndroidWebViewController) {
      android.setMediaPlaybackRequiresUserGesture(false); // new-work sound plays without a tap first
      android.setOnShowFileSelector(_pickFiles);
      android.setGeolocationPermissionsPromptCallbacks(onShowPrompt: (req) async {
        final ok = await Permission.locationWhenInUse.request().isGranted;
        return GeolocationPermissionsResponse(allow: ok, retain: false);
      });
    }
    _web.loadRequest(_home);
  }

  /// Camera / microphone (pharmacy voice notes) asked by the panel page.
  Future<void> _permission(WebViewPermissionRequest req) async {
    final perms = <Permission>[
      if (req.types.contains(WebViewPermissionResourceType.camera)) Permission.camera,
      if (req.types.contains(WebViewPermissionResourceType.microphone)) Permission.microphone,
    ];
    final all = perms.isNotEmpty && (await perms.request()).values.every((s) => s.isGranted);
    if (all) {
      await req.grant();
    } else {
      await req.deny();
    }
  }

  /// Messages the panel sends with window.SKApp.postMessage(JSON).
  Future<void> _fromPanel(String raw) async {
    final Map<String, dynamic> m;
    try {
      m = jsonDecode(raw) as Map<String, dynamic>;
    } catch (_) {
      return;
    }
    if (m['open'] is String) {
      // Printable bill and other pages: the phone's browser can print or save them as PDF.
      final u = Uri.tryParse(m['open'] as String);
      if (u != null && (u.scheme == 'https' || u.scheme == 'http')) await launchUrl(u, mode: LaunchMode.externalApplication);
    } else if (m['share'] is Map) {
      // A sheet (CSV) made in the panel: Android's share menu saves it to Files / Drive or sends it on WhatsApp.
      final s = m['share'] as Map;
      final name = safeFileName('${s['name'] ?? 'sheet.csv'}');
      final text = '${s['text'] ?? ''}';
      if (text.isEmpty || text.length > 5000000) return;
      final dir = await getTemporaryDirectory();
      final f = File('${dir.path}/$name');
      await f.writeAsString(text);
      await SharePlus.instance.share(ShareParams(files: [XFile(f.path, mimeType: 'text/csv')], title: name));
    } else if (m['changeLink'] == true) {
      widget.onChangeLink();
    }
  }

  /// What the panel's "choose file / photo" asks for: camera, gallery or a file (Excel, CSV, PDF).
  Future<List<String>> _pickFiles(FileSelectorParams p) async {
    final multiple = p.mode == FileSelectorMode.openMultiple;
    final accept = p.acceptTypes.join(',').toLowerCase();
    final onlyImages = accept.isNotEmpty && accept.split(',').every((t) => t.trim().startsWith('image/') || t.trim() == 'image/*');
    final choice = await showModalBottomSheet<String>(
      context: context,
      showDragHandle: true,
      builder: (c) => SafeArea(
        child: Column(mainAxisSize: MainAxisSize.min, children: [
          ListTile(leading: const Icon(Icons.photo_camera), title: const Text('Camera se tasveer'), onTap: () => Navigator.pop(c, 'camera')),
          ListTile(leading: const Icon(Icons.photo_library), title: const Text('Gallery se tasveer'), onTap: () => Navigator.pop(c, 'gallery')),
          if (!onlyImages)
            ListTile(leading: const Icon(Icons.description), title: const Text('File (Excel, CSV, PDF)'), onTap: () => Navigator.pop(c, 'file')),
        ]),
      ),
    );
    try {
      switch (choice) {
        case 'camera':
          if (!await Permission.camera.request().isGranted) return [];
          final x = await ImagePicker().pickImage(source: ImageSource.camera, imageQuality: 85, maxWidth: 2200);
          return x == null ? [] : [Uri.file(x.path).toString()];
        case 'gallery':
          final xs = multiple
              ? await ImagePicker().pickMultiImage(imageQuality: 85, maxWidth: 2200, limit: 30)
              : [?await ImagePicker().pickImage(source: ImageSource.gallery, imageQuality: 85, maxWidth: 2200)];
          return xs.map((x) => Uri.file(x.path).toString()).toList();
        case 'file':
          final fs = await FilePicker.pickFiles(type: FileType.any);
          final uris = fs.map((f) => f.uri.toString()).toList();
          return multiple ? uris : uris.take(1).toList();
      }
    } on PlatformException {
      // Permission refused or no camera: nothing chosen.
    }
    return [];
  }

  Future<bool> _back() async {
    if (await _web.canGoBack()) {
      await _web.goBack();
      return false;
    }
    return true;
  }

  @override
  Widget build(BuildContext context) {
    return PopScope(
      canPop: false,
      onPopInvokedWithResult: (didPop, _) async {
        if (didPop) return;
        if (await _back()) SystemNavigator.pop();
      },
      child: Scaffold(
        backgroundColor: _plum,
        body: SafeArea(
          child: Stack(children: [
            Positioned.fill(child: Container(color: Colors.white, child: WebViewWidget(controller: _web))),
            if (_progress < 100) LinearProgressIndicator(value: _progress / 100, minHeight: 3),
            if (_error != null)
              Positioned.fill(
                child: Container(
                  color: Colors.white,
                  padding: const EdgeInsets.all(24),
                  child: Column(mainAxisAlignment: MainAxisAlignment.center, children: [
                    const Icon(Icons.wifi_off, size: 56, color: Colors.black45),
                    const SizedBox(height: 12),
                    Text(_error!, textAlign: TextAlign.center, style: const TextStyle(fontSize: 17)),
                    const SizedBox(height: 18),
                    FilledButton(
                      style: FilledButton.styleFrom(backgroundColor: _plum, minimumSize: const Size(200, 48)),
                      onPressed: () {
                        setState(() => _error = null);
                        _web.reload();
                      },
                      child: const Text('Dobara koshish'),
                    ),
                    const SizedBox(height: 8),
                    TextButton(onPressed: widget.onChangeLink, child: const Text('Link badlein')),
                  ]),
                ),
              ),
          ]),
        ),
      ),
    );
  }
}
