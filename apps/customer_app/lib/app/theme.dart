import 'package:flutter/material.dart';
import 'package:flutter_core/flutter_core.dart';

/// The customer app's own look (Dec 2026 refresh): warm brand gradient, soft shadows instead of hard lines,
/// rounder corners and the Poppins font. The rider app keeps the shared [skTheme] from flutter_core.
abstract final class SkLook {
  /// Brand orange, a lighter and a deeper shade for gradients.
  static const brand = SkColors.brand;
  static const brandLight = Color(0xFFFF7A45);
  static const brandDeep = Color(0xFFC9300C);
  static const brandSoft = Color(0xFFFFEEE7);
  static const ink = SkColors.plum;
  static const muted = Color(0xFF6E6880);
  static const page = Color(0xFFF6F4FA);
  static const field = Color(0xFFF1EEF6);

  /// The orange header behind the home screen, login and hero banners.
  static const heroGradient = LinearGradient(
    begin: Alignment.topLeft,
    end: Alignment.bottomRight,
    colors: [brandLight, brand, brandDeep],
    stops: [0, .55, 1],
  );

  /// Laptop top bar: deep plum with a hint of violet.
  static const nightGradient = LinearGradient(
    begin: Alignment.centerLeft,
    end: Alignment.centerRight,
    colors: [Color(0xFF241A3A), Color(0xFF3B2563)],
  );

  /// A gentle two-tone fill made from any business type's colour.
  static LinearGradient tint(Color c, {double from = .16, double to = .05}) => LinearGradient(
        begin: Alignment.topLeft,
        end: Alignment.bottomRight,
        colors: [c.withValues(alpha: from), c.withValues(alpha: to)],
      );

  /// A strong gradient from a type colour (banners with white text).
  static LinearGradient strong(Color c) => LinearGradient(
        begin: Alignment.topLeft,
        end: Alignment.bottomRight,
        colors: [Color.lerp(c, Colors.white, .12)!, c, Color.lerp(c, Colors.black, .22)!],
        stops: const [0, .5, 1],
      );

  /// Soft shadow under white cards.
  static const cardShadow = [
    BoxShadow(color: Color(0x0F241A3A), blurRadius: 18, offset: Offset(0, 6)),
    BoxShadow(color: Color(0x08241A3A), blurRadius: 3, offset: Offset(0, 1)),
  ];

  /// White card with rounded corners and the soft shadow.
  static BoxDecoration card({double radius = 20, Color color = Colors.white}) => BoxDecoration(
        color: color,
        borderRadius: BorderRadius.circular(radius),
        boxShadow: cardShadow,
      );

  static const radius = 20.0;
}

const _font = 'Poppins';

/// Urdu letters are not in Poppins: the phone's own Urdu font draws them (NotoNaskhArabic where it is installed).
const _fallback = ['NotoNaskhArabic', 'Noto Naskh Arabic', 'Roboto'];

ThemeData skCustomerTheme() {
  final scheme = ColorScheme.fromSeed(
    seedColor: SkLook.brand,
    primary: SkLook.brand,
    secondary: SkLook.ink,
    surface: Colors.white,
  ).copyWith(
    onSurface: SkLook.ink,
    primaryContainer: SkLook.brandSoft,
    onPrimaryContainer: SkLook.brandDeep,
    surfaceContainerLowest: Colors.white,
    surfaceContainerLow: const Color(0xFFFBFAFD),
    surfaceContainer: const Color(0xFFF6F4FA),
    outlineVariant: const Color(0xFFE9E5F0),
  );
  final base = ThemeData(useMaterial3: true, colorScheme: scheme, fontFamily: _font, fontFamilyFallback: _fallback);
  final text = base.textTheme.apply(bodyColor: SkLook.ink, displayColor: SkLook.ink).copyWith(
        headlineSmall: base.textTheme.headlineSmall!.copyWith(fontWeight: FontWeight.w700, color: SkLook.ink, letterSpacing: -.3),
        titleLarge: base.textTheme.titleLarge!.copyWith(fontWeight: FontWeight.w700, color: SkLook.ink, letterSpacing: -.2),
        bodyMedium: base.textTheme.bodyMedium!.copyWith(color: SkLook.ink, height: 1.35),
      );
  const buttonText = TextStyle(fontFamily: _font, fontFamilyFallback: _fallback, fontWeight: FontWeight.w600, fontSize: 15.5);
  final round = RoundedRectangleBorder(borderRadius: BorderRadius.circular(16));
  return base.copyWith(
    // Plain ripple everywhere: no shader file needed (keeps the web build small).
    splashFactory: InkRipple.splashFactory,
    scaffoldBackgroundColor: SkLook.page,
    textTheme: text,
    dividerTheme: const DividerThemeData(color: Color(0xFFEDE9F3), thickness: 1),
    appBarTheme: const AppBarTheme(
      backgroundColor: SkLook.page,
      surfaceTintColor: Colors.transparent,
      foregroundColor: SkLook.ink,
      elevation: 0,
      scrolledUnderElevation: .5,
      centerTitle: false,
      titleTextStyle:
          TextStyle(fontFamily: _font, fontFamilyFallback: _fallback, fontSize: 19, fontWeight: FontWeight.w700, color: SkLook.ink),
    ),
    cardTheme: CardThemeData(
      color: Colors.white,
      surfaceTintColor: Colors.transparent,
      elevation: 0,
      shadowColor: const Color(0x14241A3A),
      margin: const EdgeInsets.only(top: 10),
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(18),
        side: const BorderSide(color: Color(0xFFEDE9F3)),
      ),
    ),
    listTileTheme: const ListTileThemeData(
      titleTextStyle: TextStyle(fontFamily: _font, fontFamilyFallback: _fallback, fontSize: 15, color: SkLook.ink),
      subtitleTextStyle: TextStyle(fontFamily: _font, fontFamilyFallback: _fallback, fontSize: 13, color: SkLook.muted),
      iconColor: SkLook.brand,
    ),
    filledButtonTheme: FilledButtonThemeData(
      style: FilledButton.styleFrom(
        minimumSize: const Size.fromHeight(54),
        shape: round,
        elevation: 0,
        textStyle: buttonText,
      ),
    ),
    outlinedButtonTheme: OutlinedButtonThemeData(
      style: OutlinedButton.styleFrom(
        minimumSize: const Size.fromHeight(52),
        shape: round,
        foregroundColor: SkLook.brand,
        backgroundColor: Colors.white,
        side: const BorderSide(color: Color(0xFFF3C9B9), width: 1.3),
        textStyle: buttonText,
      ),
    ),
    textButtonTheme: TextButtonThemeData(
      style: TextButton.styleFrom(textStyle: buttonText.copyWith(fontSize: 14.5), shape: round),
    ),
    elevatedButtonTheme: ElevatedButtonThemeData(
      style: ElevatedButton.styleFrom(shape: round, textStyle: buttonText, elevation: 0),
    ),
    segmentedButtonTheme: SegmentedButtonThemeData(
      style: SegmentedButton.styleFrom(
        backgroundColor: Colors.white,
        selectedBackgroundColor: SkLook.brandSoft,
        selectedForegroundColor: SkLook.brandDeep,
        side: const BorderSide(color: Color(0xFFE9E5F0)),
        padding: const EdgeInsets.symmetric(horizontal: 4),
        textStyle: buttonText.copyWith(fontSize: 12.5),
      ),
    ),
    chipTheme: ChipThemeData(
      backgroundColor: Colors.white,
      selectedColor: SkLook.brandSoft,
      side: const BorderSide(color: Color(0xFFE9E5F0)),
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
      labelStyle: const TextStyle(fontFamily: _font, fontFamilyFallback: _fallback, fontWeight: FontWeight.w500, color: SkLook.ink, fontSize: 13),
    ),
    inputDecorationTheme: InputDecorationTheme(
      filled: true,
      fillColor: Colors.white,
      contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 16),
      border: OutlineInputBorder(borderRadius: BorderRadius.circular(16), borderSide: const BorderSide(color: Color(0xFFE4DFEC))),
      enabledBorder:
          OutlineInputBorder(borderRadius: BorderRadius.circular(16), borderSide: const BorderSide(color: Color(0xFFE4DFEC))),
      focusedBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(16), borderSide: const BorderSide(color: SkLook.brand, width: 1.6)),
      labelStyle: const TextStyle(color: SkLook.muted),
      hintStyle: const TextStyle(color: Color(0xFFA29CB0)),
    ),
    navigationBarTheme: NavigationBarThemeData(
      backgroundColor: Colors.white,
      surfaceTintColor: Colors.transparent,
      elevation: 0,
      height: 68,
      shadowColor: const Color(0x22241A3A),
      indicatorColor: SkLook.brandSoft,
      indicatorShape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
      iconTheme: WidgetStateProperty.resolveWith((s) => IconThemeData(
            color: s.contains(WidgetState.selected) ? SkLook.brand : const Color(0xFF8C86A0),
            size: 25,
          )),
      labelTextStyle: WidgetStateProperty.resolveWith((s) => TextStyle(
            fontFamily: _font,
            fontFamilyFallback: _fallback,
            fontSize: 12,
            fontWeight: s.contains(WidgetState.selected) ? FontWeight.w700 : FontWeight.w500,
            color: s.contains(WidgetState.selected) ? SkLook.brand : const Color(0xFF8C86A0),
          )),
    ),
    snackBarTheme: SnackBarThemeData(
      behavior: SnackBarBehavior.floating,
      backgroundColor: SkLook.ink,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
    ),
    dialogTheme: DialogThemeData(
      backgroundColor: Colors.white,
      surfaceTintColor: Colors.transparent,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(24)),
    ),
    bottomSheetTheme: const BottomSheetThemeData(
      backgroundColor: Colors.white,
      surfaceTintColor: Colors.transparent,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(24))),
    ),
    progressIndicatorTheme: const ProgressIndicatorThemeData(color: SkLook.brand),
  );
}
