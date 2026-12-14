import 'package:audioplayers/audioplayers.dart';

class BellSound {
  AudioPlayer? _p;

  AudioPlayer get _player => _p ??= AudioPlayer()
    ..setReleaseMode(ReleaseMode.stop)
    // Rings on the ringtone volume like a call (silent mode keeps it quiet), ducking music instead of stopping it.
    ..setAudioContext(AudioContext(
      android: const AudioContextAndroid(
        usageType: AndroidUsageType.notificationRingtone,
        contentType: AndroidContentType.sonification,
        audioFocus: AndroidAudioFocus.gainTransientMayDuck,
      ),
      iOS: AudioContextIOS(category: AVAudioSessionCategory.playback, options: const {AVAudioSessionOptions.mixWithOthers}),
    ));

  /// Nothing to unlock outside the browser.
  void prepare() {}

  Future<void> ring() async {
    try {
      await _player.stop();
      await _player.play(AssetSource('sounds/sk_bell.wav'), volume: 1);
    } catch (_) {
      // No sound this time (audio busy); the next ring tries again.
    }
  }

  Future<void> stop() async {
    try {
      await _p?.stop();
    } catch (_) {}
  }

  void dispose() {
    _p?.dispose();
    _p = null;
  }
}
