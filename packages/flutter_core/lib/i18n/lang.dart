import 'package:flutter/material.dart';

import '../auth/key_store.dart';

/// The two languages of SAB KUCH. English is the default; Urdu is right-to-left.
enum AppLang { en, ur }

/// The language the app shows now. Every screen reads it through [tx].
final ValueNotifier<AppLang> appLang = ValueNotifier<AppLang>(AppLang.en);

/// True while the app is in Urdu.
bool get isUrdu => appLang.value == AppLang.ur;

/// Picks the text for the chosen language: tx('Orders', 'آرڈر').
String tx(String en, String ur) => appLang.value == AppLang.ur ? ur : en;

/// Short code sent to the server with every request (X-Lang), so its messages come in the same language.
String get langCode => appLang.value == AppLang.ur ? 'ur' : 'en';

const _storeKey = 'sk_lang';

/// Reads the language this phone or browser chose last time. Call once in main() before runApp.
Future<void> loadAppLang() async {
  try {
    final v = await const SkKeyStore().read(key: _storeKey);
    appLang.value = v == 'ur' ? AppLang.ur : AppLang.en;
  } catch (_) {
    // Storage not readable: stay in English.
  }
}

/// Switches the whole app to [lang], remembers it on this device and redraws every screen at once.
Future<void> setAppLang(AppLang lang) async {
  if (appLang.value == lang) return;
  appLang.value = lang;
  try {
    await const SkKeyStore().write(key: _storeKey, value: lang == AppLang.ur ? 'ur' : 'en');
  } catch (_) {}
  final root = WidgetsBinding.instance.rootElement;
  if (root != null) {
    void redraw(Element e) {
      e.markNeedsBuild();
      e.visitChildren(redraw);
    }

    root.visitChildren(redraw);
  }
}

/// Wraps the app so Urdu reads right-to-left and English left-to-right. Use in MaterialApp(builder: ...).
class LangDirection extends StatelessWidget {
  const LangDirection({super.key, required this.child});
  final Widget child;

  @override
  Widget build(BuildContext context) => ValueListenableBuilder<AppLang>(
        valueListenable: appLang,
        builder: (_, lang, __) =>
            Directionality(textDirection: lang == AppLang.ur ? TextDirection.rtl : TextDirection.ltr, child: child),
      );
}

/// The language button shown at the top of the screens: "اردو" while in English, "English" while in Urdu.
class LangButton extends StatelessWidget {
  const LangButton({super.key, this.color, this.compact = false});

  /// Text colour (white on a coloured bar).
  final Color? color;

  /// Smaller button for tight top bars.
  final bool compact;

  @override
  Widget build(BuildContext context) => ValueListenableBuilder<AppLang>(
        valueListenable: appLang,
        builder: (context, lang, _) {
          final ur = lang == AppLang.ur;
          return Tooltip(
            message: ur ? 'زبان بدلیں' : 'Change language',
            child: TextButton.icon(
              style: TextButton.styleFrom(
                foregroundColor: color ?? Theme.of(context).colorScheme.primary,
                padding: EdgeInsets.symmetric(horizontal: compact ? 6 : 10, vertical: 4),
                minimumSize: const Size(0, 36),
                tapTargetSize: MaterialTapTargetSize.shrinkWrap,
              ),
              onPressed: () => setAppLang(ur ? AppLang.en : AppLang.ur),
              icon: Icon(Icons.translate_rounded, size: compact ? 16 : 18),
              label: Text(ur ? 'English' : 'اردو', style: const TextStyle(fontWeight: FontWeight.w700)),
            ),
          );
        },
      );
}
