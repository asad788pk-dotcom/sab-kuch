// One ring of the bell (about one second). Android: the app's bell sound on the ringtone volume.
// Web (iPhone Safari): the same two tones drawn with Web Audio, unlocked by the customer's first tap.
export 'bell_sound_io.dart' if (dart.library.js_interop) 'bell_sound_web.dart';
