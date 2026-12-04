import 'package:material_ui/material_ui.dart';

/// Lune's night palette, the same purples as the website.
class Lune {
  static const c50 = Color(0xFFF7F2FF);
  static const c200 = Color(0xFFDCC8FF);
  static const c300 = Color(0xFFC4A0FF);
  static const c400 = Color(0xFFA974FF);
  static const c500 = Color(0xFF9147F5);
  static const c600 = Color(0xFF7C2FE0);
  static const c700 = Color(0xFF6522B8);
  static const c900 = Color(0xFF2B1150);
  static const c950 = Color(0xFF12071F);
  static const background = Color(0xFF07050E);
  static const surface = Color(0xFF120D22);
  static const surfaceHigh = Color(0xFF1B1530);
  static const outline = Color(0x1AFFFFFF);
  static const pink = Color(0xFFF472B6);
  static const green = Color(0xFF34D399);
  static const amber = Color(0xFFFCD34D);
  static const sky = Color(0xFF7DD3FC);
  static const muted = Color(0x8CFFFFFF);
  static const faint = Color(0x66FFFFFF);
  static const bubbleOut = Color(0xFF7C3AED);
  static const bubbleIn = Color(0xFF241C3B);
}

ThemeData luneTheme() {
  final scheme = ColorScheme.fromSeed(seedColor: Lune.c500, brightness: Brightness.dark).copyWith(
    primary: Lune.c500,
    onPrimary: Colors.white,
    secondary: Lune.c300,
    surface: Lune.surface,
    surfaceContainerHighest: Lune.surfaceHigh,
    outline: Lune.outline,
  );
  return ThemeData(
    useMaterial3: true,
    colorScheme: scheme,
    scaffoldBackgroundColor: Lune.background,
    appBarTheme: const AppBarTheme(backgroundColor: Lune.background, surfaceTintColor: Colors.transparent, elevation: 0, centerTitle: false,
        titleTextStyle: TextStyle(fontSize: 20, fontWeight: FontWeight.w700, color: Colors.white)),
    dividerTheme: const DividerThemeData(color: Lune.outline, space: 1, thickness: 1),
    navigationBarTheme: NavigationBarThemeData(
      backgroundColor: Lune.surface,
      indicatorColor: Lune.c500.withValues(alpha: 0.25),
      labelTextStyle: WidgetStateProperty.all(const TextStyle(fontSize: 11, fontWeight: FontWeight.w500)),
    ),
    inputDecorationTheme: InputDecorationTheme(
      filled: true,
      fillColor: Colors.white.withValues(alpha: 0.06),
      border: OutlineInputBorder(borderRadius: BorderRadius.circular(16), borderSide: BorderSide.none),
      hintStyle: const TextStyle(color: Lune.faint),
      contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 14),
    ),
    filledButtonTheme: FilledButtonThemeData(style: FilledButton.styleFrom(backgroundColor: Lune.c500, foregroundColor: Colors.white,
        shape: const StadiumBorder(), padding: const EdgeInsets.symmetric(horizontal: 22, vertical: 14))),
    snackBarTheme: const SnackBarThemeData(behavior: SnackBarBehavior.floating, backgroundColor: Lune.surfaceHigh, contentTextStyle: TextStyle(color: Colors.white)),
    bottomSheetTheme: const BottomSheetThemeData(backgroundColor: Lune.surfaceHigh, surfaceTintColor: Colors.transparent),
    dialogTheme: const DialogThemeData(backgroundColor: Lune.surfaceHigh, surfaceTintColor: Colors.transparent),
    popupMenuTheme: const PopupMenuThemeData(color: Lune.surfaceHigh, surfaceTintColor: Colors.transparent),
  );
}
