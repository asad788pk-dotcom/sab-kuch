import 'dart:js_interop';

import 'package:web/web.dart' as web;

/// Safari (and Chrome) play sound only after the person has touched the page once. The first tap anywhere
/// opens the audio; every ring after that is made on the spot from two tones, so no file has to load.
class BellSound {
  web.AudioContext? _ctx;
  JSFunction? _unlock;

  void prepare() {
    if (_unlock != null) return;
    _unlock = ((web.Event _) => _open()).toJS;
    for (final e in ['pointerdown', 'touchend', 'keydown']) {
      web.document.addEventListener(e, _unlock);
    }
  }

  void _open() {
    try {
      final c = _ctx ??= web.AudioContext();
      if (c.state == 'suspended') c.resume();
      // A silent blip inside the tap itself is what iPhone needs to allow later sounds.
      final o = c.createOscillator();
      final g = c.createGain()..gain.value = 0.0001;
      o.connect(g);
      g.connect(c.destination);
      o.start();
      o.stop(c.currentTime + 0.02);
    } catch (_) {}
  }

  Future<void> ring() async {
    final c = _ctx;
    if (c == null) return; // not touched yet: the banner on screen still shows the bill
    try {
      if (c.state == 'suspended') c.resume();
      final t0 = c.currentTime + 0.02;
      const notes = [(1318.5, 0.0, 0.22), (987.8, 0.26, 0.22), (1318.5, 0.56, 0.22), (987.8, 0.82, 0.30)];
      for (final (f, at, d) in notes) {
        final o = c.createOscillator()..frequency.value = f;
        final g = c.createGain();
        final s = t0 + at;
        g.gain.setValueAtTime(0.0001, s);
        g.gain.exponentialRampToValueAtTime(0.5, s + 0.01);
        g.gain.exponentialRampToValueAtTime(0.0001, s + d);
        o.connect(g);
        g.connect(c.destination);
        o.start(s);
        o.stop(s + d + 0.02);
      }
    } catch (_) {}
  }

  Future<void> stop() async {}

  void dispose() {
    final u = _unlock;
    if (u != null) {
      for (final e in ['pointerdown', 'touchend', 'keydown']) {
        web.document.removeEventListener(e, u);
      }
    }
    _unlock = null;
  }
}
