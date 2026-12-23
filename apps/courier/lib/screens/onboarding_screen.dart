import 'dart:async';

import 'package:flutter/material.dart';

import '../app_scope.dart';
import '../core/i18n.dart';
import '../core/theme.dart';
import '../widgets/truck_loader.dart';

const _greetings = ['Olá', 'Hello', 'Hola'];

/// Order of the language list, as each language names itself.
const _languages = ['pt', 'en', 'es'];

/// First launch: a greeting, the language and one way forward.
class OnboardingScreen extends StatefulWidget {
  const OnboardingScreen({super.key});

  @override
  State<OnboardingScreen> createState() => _OnboardingScreenState();
}

class _OnboardingScreenState extends State<OnboardingScreen> {
  Timer? _timer;
  int _greeting = 0;
  bool _preselected = false;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    _timer?.cancel();
    if (!AppMotion.reduced(context)) {
      _timer = Timer.periodic(const Duration(milliseconds: 2200), (_) {
        setState(() => _greeting = (_greeting + 1) % _greetings.length);
      });
    }
    if (_preselected) return;
    _preselected = true;
    final scope = AppScope.of(context);
    final device = View.of(context).platformDispatcher.locale.languageCode;
    if (!scope.controller.prefs.languageChosen && _languages.contains(device)) {
      WidgetsBinding.instance.addPostFrameCallback((_) => scope.settings.setLanguage(device));
    }
  }

  @override
  void dispose() {
    _timer?.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final scope = AppScope.of(context);
    final t = AppStrings.of(context);
    final palette = context.palette;
    return Scaffold(
      body: SafeArea(
        child: Column(
          children: [
            Expanded(
              child: LayoutBuilder(
                builder: (context, constraints) => SingleChildScrollView(
                  padding: const EdgeInsets.symmetric(horizontal: AppSpace.xl),
                  child: ConstrainedBox(
                    constraints: BoxConstraints(minHeight: constraints.maxHeight),
                    child: Column(
                      mainAxisAlignment: MainAxisAlignment.center,
                      children: [
                        const SizedBox(height: AppSpace.xl),
                        const TruckLoader(width: 116),
                        const SizedBox(height: AppSpace.xl),
                        AnimatedSwitcher(
                          duration: AppMotion.scaled(context, const Duration(milliseconds: 420)),
                          switchInCurve: Curves.easeOutCubic,
                          transitionBuilder: (child, animation) => FadeTransition(
                            opacity: animation,
                            child: SlideTransition(
                              position: Tween(
                                begin: const Offset(0, 0.25),
                                end: Offset.zero,
                              ).animate(animation),
                              child: child,
                            ),
                          ),
                          child: Text(
                            _greetings[_greeting],
                            key: ValueKey(_greeting),
                            style: AppText.displayStyle(context, size: 52, height: 1.2),
                          ),
                        ),
                        const SizedBox(height: AppSpace.sm),
                        Text(
                          t('onboarding.welcome'),
                          textAlign: TextAlign.center,
                          style: AppText.bodyStyle(context, size: 15, color: palette.soft),
                        ),
                        const SizedBox(height: AppSpace.xxl),
                        ListenableBuilder(
                          listenable: scope.settings,
                          builder: (context, _) => _LanguageList(
                            selected: scope.settings.language,
                            onSelected: scope.settings.setLanguage,
                          ),
                        ),
                        const SizedBox(height: AppSpace.xl),
                      ],
                    ),
                  ),
                ),
              ),
            ),
            Padding(
              padding: const EdgeInsets.fromLTRB(
                AppSpace.xl,
                AppSpace.sm,
                AppSpace.xl,
                AppSpace.lg,
              ),
              child: SizedBox(
                width: double.infinity,
                child: FilledButton(
                  key: const Key('onboardingContinue'),
                  onPressed: () async {
                    await scope.settings.setLanguage(scope.settings.language);
                    await scope.controller.completeOnboarding();
                  },
                  child: Text(t('onboarding.continue')),
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

/// Grouped list with a check on the chosen row.
class _LanguageList extends StatelessWidget {
  const _LanguageList({required this.selected, required this.onSelected});

  final String selected;
  final ValueChanged<String> onSelected;

  @override
  Widget build(BuildContext context) {
    final palette = context.palette;
    return Material(
      color: palette.sheet,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(AppText.radiusPanel),
        side: BorderSide(color: palette.line),
      ),
      clipBehavior: Clip.antiAlias,
      child: Column(
        children: [
          for (final code in _languages) ...[
            if (code != _languages.first)
              Divider(height: 1, indent: AppSpace.lg, color: palette.line),
            Semantics(
              selected: code == selected,
              button: true,
              child: InkWell(
                key: Key('onboarding-lang-$code'),
                onTap: () => onSelected(code),
                child: ConstrainedBox(
                  constraints: const BoxConstraints(minHeight: 56),
                  child: Padding(
                    padding: const EdgeInsets.symmetric(horizontal: AppSpace.lg),
                    child: Row(
                      children: [
                        Expanded(
                          child: Text(
                            languageNames[code]!,
                            style: AppText.bodyStyle(context, size: 16),
                          ),
                        ),
                        AnimatedOpacity(
                          duration: AppMotion.scaled(context, AppMotion.quick),
                          opacity: code == selected ? 1 : 0,
                          child: Icon(Icons.check, color: palette.route),
                        ),
                      ],
                    ),
                  ),
                ),
              ),
            ),
          ],
        ],
      ),
    );
  }
}
