import 'package:flutter/material.dart';

/// RotaNow design tokens shared with the web Command Center.
@immutable
class AppPalette extends ThemeExtension<AppPalette> {
  const AppPalette({
    required this.paper,
    required this.sheet,
    required this.ink,
    required this.soft,
    required this.line,
    required this.wash,
    required this.route,
    required this.routeInk,
    required this.select,
    required this.warn,
    required this.warnInk,
    required this.danger,
    required this.dangerInk,
    required this.mapBackground,
    required this.mapOverlay,
  });

  final Color paper;
  final Color sheet;
  final Color ink;
  final Color soft;
  final Color line;
  final Color wash;
  final Color route;
  final Color routeInk;
  final Color select;
  final Color warn;
  final Color warnInk;
  final Color danger;
  final Color dangerInk;
  final Color mapBackground;
  final Color mapOverlay;

  static const light = AppPalette(
    paper: Color(0xFFF6F6F3),
    sheet: Color(0xFFFFFFFF),
    ink: Color(0xFF11161C),
    soft: Color(0xFF52606D),
    line: Color(0xFFE2E5E9),
    wash: Color(0xFFEEF0EE),
    route: Color(0xFF0A7B5A),
    routeInk: Color(0xFFFFFFFF),
    select: Color(0xFF1D4ED8),
    warn: Color(0xFFC27803),
    warnInk: Color(0xFF875300),
    danger: Color(0xFFC81E1E),
    dangerInk: Color(0xFFFFFFFF),
    mapBackground: Color(0xFFF1F1EC),
    mapOverlay: Color(0xFFF6F6F3),
  );

  static const dark = AppPalette(
    paper: Color(0xFF0B0F14),
    sheet: Color(0xFF121821),
    ink: Color(0xFFEEF2F6),
    soft: Color(0xFFA3B0BF),
    line: Color(0xFF263141),
    wash: Color(0xFF1A2230),
    route: Color(0xFF10B981),
    routeInk: Color(0xFF04140E),
    select: Color(0xFF3B82F6),
    warn: Color(0xFFE39A22),
    warnInk: Color(0xFFF0B24A),
    danger: Color(0xFFF05252),
    dangerInk: Color(0xFF1C0505),
    mapBackground: Color(0xFF0D1218),
    mapOverlay: Color(0xFF0F151D),
  );

  @override
  AppPalette copyWith({
    Color? paper,
    Color? sheet,
    Color? ink,
    Color? soft,
    Color? line,
    Color? wash,
    Color? route,
    Color? routeInk,
    Color? select,
    Color? warn,
    Color? warnInk,
    Color? danger,
    Color? dangerInk,
    Color? mapBackground,
    Color? mapOverlay,
  }) => AppPalette(
    paper: paper ?? this.paper,
    sheet: sheet ?? this.sheet,
    ink: ink ?? this.ink,
    soft: soft ?? this.soft,
    line: line ?? this.line,
    wash: wash ?? this.wash,
    route: route ?? this.route,
    routeInk: routeInk ?? this.routeInk,
    select: select ?? this.select,
    warn: warn ?? this.warn,
    warnInk: warnInk ?? this.warnInk,
    danger: danger ?? this.danger,
    dangerInk: dangerInk ?? this.dangerInk,
    mapBackground: mapBackground ?? this.mapBackground,
    mapOverlay: mapOverlay ?? this.mapOverlay,
  );

  @override
  AppPalette lerp(ThemeExtension<AppPalette>? other, double t) {
    if (other is! AppPalette) return this;
    return AppPalette(
      paper: Color.lerp(paper, other.paper, t)!,
      sheet: Color.lerp(sheet, other.sheet, t)!,
      ink: Color.lerp(ink, other.ink, t)!,
      soft: Color.lerp(soft, other.soft, t)!,
      line: Color.lerp(line, other.line, t)!,
      wash: Color.lerp(wash, other.wash, t)!,
      route: Color.lerp(route, other.route, t)!,
      routeInk: Color.lerp(routeInk, other.routeInk, t)!,
      select: Color.lerp(select, other.select, t)!,
      warn: Color.lerp(warn, other.warn, t)!,
      warnInk: Color.lerp(warnInk, other.warnInk, t)!,
      danger: Color.lerp(danger, other.danger, t)!,
      dangerInk: Color.lerp(dangerInk, other.dangerInk, t)!,
      mapBackground: Color.lerp(mapBackground, other.mapBackground, t)!,
      mapOverlay: Color.lerp(mapOverlay, other.mapOverlay, t)!,
    );
  }
}

extension AppPaletteContext on BuildContext {
  AppPalette get palette => Theme.of(this).extension<AppPalette>() ?? AppPalette.light;
  bool get isDark => Theme.of(this).brightness == Brightness.dark;
}

abstract final class AppText {
  static const display = 'PlusJakartaSans';
  static const body = 'Inter';
  static const mono = 'JetBrainsMono';

  static const double hairline = 1;
  static const double radius = 3;
  static const double radiusControl = 4;
  static const double radiusPanel = 6;

  static TextStyle displayStyle(
    BuildContext context, {
    double size = 22,
    FontWeight weight = FontWeight.w700,
    Color? color,
    double height = 1.15,
  }) => TextStyle(
    fontFamily: display,
    fontSize: size,
    fontWeight: weight,
    color: color ?? context.palette.ink,
    height: height,
    letterSpacing: -0.01 * size,
  );

  static TextStyle bodyStyle(
    BuildContext context, {
    double size = 14,
    FontWeight weight = FontWeight.w400,
    Color? color,
    double height = 1.45,
  }) => TextStyle(
    fontFamily: body,
    fontSize: size,
    fontWeight: weight,
    color: color ?? context.palette.ink,
    height: height,
  );

  static TextStyle monoStyle(
    BuildContext context, {
    double size = 12,
    FontWeight weight = FontWeight.w600,
    Color? color,
  }) => TextStyle(
    fontFamily: mono,
    fontSize: size,
    fontWeight: weight,
    color: color ?? context.palette.ink,
    fontFeatures: const [FontFeature.tabularFigures()],
  );

  static TextStyle eyebrow(BuildContext context) => TextStyle(
    fontFamily: body,
    fontSize: 10,
    fontWeight: FontWeight.w600,
    letterSpacing: 0.8,
    color: context.palette.soft,
  );
}

/// Spacing scale: every gap and padding comes from here.
abstract final class AppSpace {
  static const double xs = 4;
  static const double sm = 8;
  static const double md = 12;
  static const double lg = 16;
  static const double xl = 24;
  static const double xxl = 32;

  /// Smallest side of anything the driver taps.
  static const double touch = 48;
}

abstract final class AppMotion {
  static bool reduced(BuildContext context) {
    final media = MediaQuery.maybeOf(context);
    if (media == null) return false;
    return media.disableAnimations || media.accessibleNavigation;
  }

  static Duration scaled(BuildContext context, Duration base) =>
      reduced(context) ? Duration.zero : base;

  /// Feedback to a touch.
  static const quick = Duration(milliseconds: 160);

  /// Screens, steps and sheets coming in.
  static const enter = Duration(milliseconds: 280);
}

/// Screens slide in a short step and fade; reduced motion swaps them at once.
class _PageMotion extends PageTransitionsBuilder {
  const _PageMotion();

  @override
  Widget buildTransitions<T>(
    PageRoute<T> route,
    BuildContext context,
    Animation<double> animation,
    Animation<double> secondaryAnimation,
    Widget child,
  ) {
    if (AppMotion.reduced(context)) return child;
    final curve = CurvedAnimation(parent: animation, curve: Curves.easeOutCubic);
    return FadeTransition(
      opacity: curve,
      child: SlideTransition(
        position: Tween(begin: const Offset(0.06, 0), end: Offset.zero).animate(curve),
        child: child,
      ),
    );
  }
}

ThemeData buildAppTheme({required bool dark}) {
  final p = dark ? AppPalette.dark : AppPalette.light;
  final brightness = dark ? Brightness.dark : Brightness.light;
  final base = ThemeData(brightness: brightness, useMaterial3: true);
  final textTheme = base.textTheme.apply(
    fontFamily: AppText.body,
    bodyColor: p.ink,
    displayColor: p.ink,
  );
  final shape = RoundedRectangleBorder(borderRadius: BorderRadius.circular(AppText.radiusControl));
  return base.copyWith(
    scaffoldBackgroundColor: p.paper,
    canvasColor: p.sheet,
    cardColor: p.sheet,
    dividerColor: p.line,
    splashFactory: NoSplash.splashFactory,
    highlightColor: Colors.transparent,
    extensions: [p],
    pageTransitionsTheme: const PageTransitionsTheme(
      builders: {
        TargetPlatform.android: _PageMotion(),
        TargetPlatform.iOS: _PageMotion(),
        TargetPlatform.linux: _PageMotion(),
      },
    ),
    materialTapTargetSize: MaterialTapTargetSize.padded,
    colorScheme: ColorScheme(
      brightness: brightness,
      primary: p.route,
      onPrimary: p.routeInk,
      secondary: p.select,
      onSecondary: Colors.white,
      error: p.danger,
      onError: p.dangerInk,
      surface: p.sheet,
      onSurface: p.ink,
      outline: p.line,
      outlineVariant: p.line,
      surfaceContainerHighest: p.wash,
      onSurfaceVariant: p.soft,
      tertiary: p.warn,
      onTertiary: p.paper,
    ),
    textTheme: textTheme.copyWith(
      displayLarge: TextStyle(
        fontFamily: AppText.display,
        fontSize: 34,
        fontWeight: FontWeight.w700,
        color: p.ink,
        height: 1.08,
      ),
      displayMedium: TextStyle(
        fontFamily: AppText.display,
        fontSize: 28,
        fontWeight: FontWeight.w700,
        color: p.ink,
        height: 1.1,
      ),
      headlineMedium: TextStyle(
        fontFamily: AppText.display,
        fontSize: 22,
        fontWeight: FontWeight.w700,
        color: p.ink,
        height: 1.15,
      ),
      titleLarge: TextStyle(
        fontFamily: AppText.display,
        fontSize: 18,
        fontWeight: FontWeight.w700,
        color: p.ink,
        height: 1.2,
      ),
      titleMedium: TextStyle(
        fontFamily: AppText.display,
        fontSize: 15,
        fontWeight: FontWeight.w600,
        color: p.ink,
      ),
      bodyLarge: TextStyle(fontFamily: AppText.body, fontSize: 15, color: p.ink, height: 1.45),
      bodyMedium: TextStyle(fontFamily: AppText.body, fontSize: 14, color: p.ink, height: 1.45),
      bodySmall: TextStyle(fontFamily: AppText.body, fontSize: 12, color: p.soft, height: 1.4),
      labelLarge: TextStyle(
        fontFamily: AppText.body,
        fontSize: 14,
        fontWeight: FontWeight.w600,
        color: p.ink,
      ),
      labelSmall: TextStyle(
        fontFamily: AppText.body,
        fontSize: 10,
        letterSpacing: 0.8,
        fontWeight: FontWeight.w600,
        color: p.soft,
      ),
    ),
    appBarTheme: AppBarTheme(
      backgroundColor: p.paper,
      foregroundColor: p.ink,
      elevation: 0,
      scrolledUnderElevation: 0,
      surfaceTintColor: Colors.transparent,
      centerTitle: false,
      titleTextStyle: TextStyle(
        fontFamily: AppText.display,
        fontSize: 18,
        fontWeight: FontWeight.w700,
        color: p.ink,
      ),
    ),
    cardTheme: CardThemeData(
      color: p.sheet,
      elevation: 0,
      margin: EdgeInsets.zero,
      surfaceTintColor: Colors.transparent,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(AppText.radiusPanel),
        side: BorderSide(color: p.line, width: AppText.hairline),
      ),
    ),
    dialogTheme: DialogThemeData(
      backgroundColor: p.sheet,
      surfaceTintColor: Colors.transparent,
      elevation: 0,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(AppText.radiusPanel),
        side: BorderSide(color: p.line, width: AppText.hairline),
      ),
      titleTextStyle: TextStyle(
        fontFamily: AppText.display,
        fontSize: 18,
        fontWeight: FontWeight.w700,
        color: p.ink,
      ),
      contentTextStyle: TextStyle(
        fontFamily: AppText.body,
        fontSize: 14,
        color: p.soft,
        height: 1.45,
      ),
    ),
    bottomSheetTheme: BottomSheetThemeData(
      backgroundColor: p.sheet,
      surfaceTintColor: Colors.transparent,
      elevation: 0,
      modalBackgroundColor: p.sheet,
      shape: RoundedRectangleBorder(
        borderRadius: const BorderRadius.vertical(top: Radius.circular(AppText.radiusPanel)),
        side: BorderSide(color: p.line, width: AppText.hairline),
      ),
    ),
    segmentedButtonTheme: SegmentedButtonThemeData(
      style: SegmentedButton.styleFrom(
        shape: shape,
        side: BorderSide(color: p.line, width: AppText.hairline),
        minimumSize: const Size(AppSpace.touch, AppSpace.touch),
        selectedBackgroundColor: p.ink,
        selectedForegroundColor: p.paper,
        foregroundColor: p.ink,
        textStyle: const TextStyle(
          fontFamily: AppText.body,
          fontSize: 13,
          fontWeight: FontWeight.w600,
        ),
      ),
    ),
    filledButtonTheme: FilledButtonThemeData(
      style: FilledButton.styleFrom(
        backgroundColor: p.route,
        foregroundColor: p.routeInk,
        disabledBackgroundColor: p.line,
        disabledForegroundColor: p.soft,
        minimumSize: const Size(48, 52),
        padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
        shape: shape,
        textStyle: const TextStyle(
          fontFamily: AppText.body,
          fontSize: 14,
          fontWeight: FontWeight.w600,
        ),
      ),
    ),
    outlinedButtonTheme: OutlinedButtonThemeData(
      style: OutlinedButton.styleFrom(
        foregroundColor: p.ink,
        minimumSize: const Size(48, AppSpace.touch),
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
        side: BorderSide(color: p.line, width: AppText.hairline),
        shape: shape,
        textStyle: const TextStyle(
          fontFamily: AppText.body,
          fontSize: 14,
          fontWeight: FontWeight.w600,
        ),
      ),
    ),
    textButtonTheme: TextButtonThemeData(
      style: TextButton.styleFrom(
        foregroundColor: p.select,
        minimumSize: const Size(AppSpace.touch, AppSpace.touch),
        shape: shape,
        textStyle: const TextStyle(
          fontFamily: AppText.body,
          fontSize: 13,
          fontWeight: FontWeight.w600,
        ),
      ),
    ),
    iconButtonTheme: IconButtonThemeData(
      style: IconButton.styleFrom(
        foregroundColor: p.ink,
        minimumSize: const Size(AppSpace.touch, AppSpace.touch),
        shape: shape,
      ),
    ),
    inputDecorationTheme: InputDecorationTheme(
      filled: true,
      fillColor: p.sheet,
      contentPadding: const EdgeInsets.symmetric(horizontal: 12, vertical: 12),
      labelStyle: TextStyle(fontFamily: AppText.body, color: p.soft, fontSize: 13),
      floatingLabelStyle: TextStyle(fontFamily: AppText.body, color: p.route, fontSize: 12),
      hintStyle: TextStyle(fontFamily: AppText.body, color: p.soft, fontSize: 13),
      border: OutlineInputBorder(
        borderRadius: BorderRadius.circular(AppText.radiusControl),
        borderSide: BorderSide(color: p.line, width: AppText.hairline),
      ),
      enabledBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(AppText.radiusControl),
        borderSide: BorderSide(color: p.line, width: AppText.hairline),
      ),
      focusedBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(AppText.radiusControl),
        borderSide: BorderSide(color: p.select, width: 1.5),
      ),
      errorBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(AppText.radiusControl),
        borderSide: BorderSide(color: p.danger, width: AppText.hairline),
      ),
      focusedErrorBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(AppText.radiusControl),
        borderSide: BorderSide(color: p.danger, width: 1.5),
      ),
      errorStyle: TextStyle(fontFamily: AppText.body, color: p.danger, fontSize: 12),
    ),
    checkboxTheme: CheckboxThemeData(
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(2)),
      side: BorderSide(color: p.soft, width: 1.5),
      fillColor: WidgetStateProperty.resolveWith(
        (states) => states.contains(WidgetState.selected) ? p.route : Colors.transparent,
      ),
      checkColor: WidgetStatePropertyAll(p.routeInk),
    ),
    switchTheme: SwitchThemeData(
      thumbColor: WidgetStateProperty.resolveWith(
        (states) => states.contains(WidgetState.selected) ? p.routeInk : p.soft,
      ),
      trackColor: WidgetStateProperty.resolveWith(
        (states) => states.contains(WidgetState.selected) ? p.route : p.line,
      ),
      trackOutlineColor: WidgetStatePropertyAll(p.line),
    ),
    chipTheme: ChipThemeData(
      backgroundColor: p.wash,
      selectedColor: p.route,
      side: BorderSide(color: p.line, width: AppText.hairline),
      shape: shape,
      labelStyle: TextStyle(fontFamily: AppText.body, fontSize: 12, color: p.ink),
      secondaryLabelStyle: TextStyle(fontFamily: AppText.body, fontSize: 12, color: p.routeInk),
      padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
    ),
    dividerTheme: DividerThemeData(color: p.line, thickness: AppText.hairline, space: 1),
    snackBarTheme: SnackBarThemeData(
      backgroundColor: p.ink,
      contentTextStyle: TextStyle(fontFamily: AppText.body, fontSize: 13, color: p.paper),
      behavior: SnackBarBehavior.floating,
      elevation: 0,
      shape: shape,
    ),
    progressIndicatorTheme: ProgressIndicatorThemeData(color: p.route),
    listTileTheme: ListTileThemeData(
      iconColor: p.ink,
      textColor: p.ink,
      contentPadding: const EdgeInsets.symmetric(horizontal: 4),
      titleTextStyle: TextStyle(fontFamily: AppText.body, fontSize: 14, color: p.ink),
      subtitleTextStyle: TextStyle(fontFamily: AppText.body, fontSize: 12, color: p.soft),
    ),
    bottomNavigationBarTheme: BottomNavigationBarThemeData(
      backgroundColor: p.sheet,
      selectedItemColor: p.route,
      unselectedItemColor: p.soft,
      type: BottomNavigationBarType.fixed,
      elevation: 0,
      selectedLabelStyle: const TextStyle(
        fontFamily: AppText.body,
        fontSize: 11,
        fontWeight: FontWeight.w600,
      ),
      unselectedLabelStyle: const TextStyle(fontFamily: AppText.body, fontSize: 11),
    ),
    navigationBarTheme: NavigationBarThemeData(
      backgroundColor: p.sheet,
      indicatorColor: p.wash,
      elevation: 0,
      surfaceTintColor: Colors.transparent,
      labelTextStyle: WidgetStateProperty.resolveWith(
        (states) => TextStyle(
          fontFamily: AppText.body,
          fontSize: 11,
          fontWeight: states.contains(WidgetState.selected) ? FontWeight.w600 : FontWeight.w500,
          color: states.contains(WidgetState.selected) ? p.route : p.soft,
        ),
      ),
      iconTheme: WidgetStateProperty.resolveWith(
        (states) => IconThemeData(
          size: 22,
          color: states.contains(WidgetState.selected) ? p.route : p.soft,
        ),
      ),
    ),
  );
}
