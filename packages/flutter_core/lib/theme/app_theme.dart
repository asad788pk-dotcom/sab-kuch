import 'package:flutter/material.dart';

/// Brand colours shared by the customer and rider apps (match the demo).
class SkColors {
  static const brand = Color(0xFFE8461E);
  static const plum = Color(0xFF241A3A);
  static const ok = Color(0xFF0F8A5F);
  static const okBg = Color(0xFFE3F7EE);
  static const warn = Color(0xFFB07A00);
  static const screen = Color(0xFFF7F5FA);
  static const line = Color(0xFFE7E2EE);
}

ThemeData skTheme() {
  final scheme = ColorScheme.fromSeed(
    seedColor: SkColors.brand,
    primary: SkColors.brand,
    secondary: SkColors.plum,
    surface: Colors.white,
  );
  return ThemeData(
    useMaterial3: true,
    // Plain ripple everywhere: no shader file needed (keeps the web build small).
    splashFactory: InkRipple.splashFactory,
    colorScheme: scheme,
    scaffoldBackgroundColor: SkColors.screen,
    appBarTheme: const AppBarTheme(
      backgroundColor: SkColors.screen,
      foregroundColor: SkColors.plum,
      elevation: 0,
      centerTitle: false,
      titleTextStyle: TextStyle(fontSize: 20, fontWeight: FontWeight.w800, color: SkColors.plum),
    ),
    cardTheme: CardThemeData(
      color: Colors.white,
      elevation: 0,
      margin: const EdgeInsets.only(top: 10),
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(16),
        side: const BorderSide(color: SkColors.line),
      ),
    ),
    filledButtonTheme: FilledButtonThemeData(
      style: FilledButton.styleFrom(
        minimumSize: const Size.fromHeight(52),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
        textStyle: const TextStyle(fontWeight: FontWeight.w700, fontSize: 16),
      ),
    ),
    outlinedButtonTheme: OutlinedButtonThemeData(
      style: OutlinedButton.styleFrom(
        minimumSize: const Size.fromHeight(52),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
      ),
    ),
    inputDecorationTheme: InputDecorationTheme(
      filled: true,
      fillColor: Colors.white,
      border: OutlineInputBorder(borderRadius: BorderRadius.circular(14)),
    ),
  );
}
