/// Build-time settings, passed with --dart-define.
///   flutter run --dart-define=API_BASE=https://api.sabkuch.pk
///   flutter run --dart-define=DEMO=true   (no server needed, fake jobs)
const apiBase = String.fromEnvironment('API_BASE', defaultValue: 'http://10.0.2.2:4000');
const demoMode = bool.fromEnvironment('DEMO');

/// Local testing on a laptop: rider position is simulated around Multan (like DEMO) but sent to the real API,
/// so dispatch can find the rider.  flutter build web --dart-define=SIM_GPS=true
const simGps = bool.fromEnvironment('SIM_GPS');
