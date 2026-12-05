/// Build-time settings, passed with --dart-define.
///   flutter run --dart-define=API_BASE=https://api.sabkuch.pk
///   flutter run --dart-define=DEMO=true   (no server needed, fake jobs)
const apiBase = String.fromEnvironment('API_BASE', defaultValue: 'http://10.0.2.2:4000');
const demoMode = bool.fromEnvironment('DEMO');
