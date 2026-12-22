/// Default API address. Override with `--dart-define=ROTANOW_API=https://host`.
const String defaultServerUrl = String.fromEnvironment(
  'ROTANOW_API',
  defaultValue: 'http://10.0.2.2:8861',
);
