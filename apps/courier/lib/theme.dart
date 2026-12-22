import 'package:flutter/material.dart';

/// Tokens shared with the web app (public/css/tokens.css): cold work paper,
/// ink text, route-blue action; green/amber/red only as semantics.
abstract final class Tone {
  static const field = Color(0xFFEDF1F4);
  static const concrete = Color(0xFFE2E8EE);
  static const plate = Color(0xFFFFFFFF);
  static const asphalt = Color(0xFF16222B);
  static const sign = Color(0xFF5C6B78);
  static const curb = Color(0xFFB9C4CD);
  static const ink = Color(0xFF17242E);
  static const action = Color(0xFF1D6FB8);
  static const actionPressed = Color(0xFF155A96);
  static const water = Color(0xFFC9DDEC);
  static const delivered = Color(0xFF227E5B);
  static const late = Color(0xFF9A6A00);
  static const failure = Color(0xFFB3261E);
}

ThemeData rodekTheme() {
  final shape = RoundedRectangleBorder(borderRadius: BorderRadius.circular(6));
  const button = Size(48, 52);
  const label = TextStyle(
    fontFamily: 'Geologica',
    fontSize: 16,
    fontWeight: FontWeight.w600,
  );
  return ThemeData(
    useMaterial3: true,
    fontFamily: 'Geologica',
    scaffoldBackgroundColor: Tone.field,
    colorScheme: const ColorScheme.light(
      primary: Tone.action,
      onPrimary: Colors.white,
      surface: Tone.plate,
      onSurface: Tone.asphalt,
      outline: Tone.curb,
      error: Tone.failure,
    ),
    dialogTheme: DialogThemeData(
      backgroundColor: Tone.plate,
      surfaceTintColor: Colors.transparent,
      elevation: 0,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(6),
        side: const BorderSide(color: Tone.curb),
      ),
      titleTextStyle: const TextStyle(
        fontFamily: 'Geologica',
        fontSize: 18,
        fontWeight: FontWeight.w600,
        color: Tone.asphalt,
      ),
    ),
    filledButtonTheme: FilledButtonThemeData(
      style: FilledButton.styleFrom(
        shape: shape,
        minimumSize: button,
        textStyle: label,
      ),
    ),
    outlinedButtonTheme: OutlinedButtonThemeData(
      style: OutlinedButton.styleFrom(
        shape: shape,
        minimumSize: button,
        textStyle: label,
        foregroundColor: Tone.asphalt,
        side: const BorderSide(color: Tone.sign),
      ),
    ),
    inputDecorationTheme: InputDecorationTheme(
      filled: true,
      fillColor: Colors.white,
      border: OutlineInputBorder(borderRadius: BorderRadius.circular(6)),
    ),
  );
}
