import 'package:flutter/material.dart';
import 'package:shared_preferences/shared_preferences.dart';

/// English is the default. The partner can switch to Urdu on the first screen, or in the panel
/// (the panel tells the app, so both stay the same).
enum AppLang { en, ur }

final ValueNotifier<AppLang> appLang = ValueNotifier<AppLang>(AppLang.en);

String tx(String en, String ur) => appLang.value == AppLang.ur ? ur : en;

const _key = 'sk_lang';

Future<void> loadAppLang() async {
  final p = await SharedPreferences.getInstance();
  appLang.value = p.getString(_key) == 'ur' ? AppLang.ur : AppLang.en;
}

Future<void> setAppLang(AppLang lang) async {
  if (appLang.value == lang) return;
  appLang.value = lang;
  final root = WidgetsBinding.instance.rootElement;
  if (root != null) {
    void redraw(Element e) {
      e.markNeedsBuild();
      e.visitChildren(redraw);
    }

    root.visitChildren(redraw);
  }
  final p = await SharedPreferences.getInstance();
  await p.setString(_key, lang == AppLang.ur ? 'ur' : 'en');
}

/// Rebuilds the app in the chosen language, right-to-left for Urdu.
class LangDirection extends StatelessWidget {
  const LangDirection({super.key, required this.child});
  final Widget child;
  @override
  Widget build(BuildContext context) => ValueListenableBuilder<AppLang>(
        valueListenable: appLang,
        builder: (context, lang, _) => Directionality(
          textDirection: lang == AppLang.ur ? TextDirection.rtl : TextDirection.ltr,
          child: child,
        ),
      );
}

/// "اردو" / "English" switch.
class LangButton extends StatelessWidget {
  const LangButton({super.key, this.color});
  final Color? color;
  @override
  Widget build(BuildContext context) => ValueListenableBuilder<AppLang>(
        valueListenable: appLang,
        builder: (context, lang, _) {
          final ur = lang == AppLang.ur;
          return TextButton.icon(
            style: TextButton.styleFrom(foregroundColor: color),
            onPressed: () => setAppLang(ur ? AppLang.en : AppLang.ur),
            icon: const Icon(Icons.translate_rounded, size: 18),
            label: Text(ur ? 'English' : 'اردو', style: const TextStyle(fontWeight: FontWeight.w700)),
          );
        },
      );
}
