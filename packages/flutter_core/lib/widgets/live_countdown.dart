import 'dart:async';

import 'package:flutter/material.dart';

import '../theme/app_theme.dart';
import '../i18n/lang.dart';

/// A card with a label, a ticking "m:ss" and a bar that fills as the time runs out.
/// The server sends the start and the deadline; every screen counts down from the same numbers.
class LiveCountdown extends StatefulWidget {
  const LiveCountdown({super.key, required this.label, required this.due, this.start, this.lateText});
  final String label;
  final DateTime due;
  final DateTime? start;
  /// Shown once the time is up (the step is late but still going).
  final String? lateText;

  @override
  State<LiveCountdown> createState() => _LiveCountdownState();
}

class _LiveCountdownState extends State<LiveCountdown> {
  Timer? _t;

  @override
  void initState() {
    super.initState();
    _t = Timer.periodic(const Duration(seconds: 1), (_) => setState(() {}));
  }

  @override
  void dispose() {
    _t?.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final now = DateTime.now();
    final left = widget.due.difference(now);
    final late = left.inSeconds <= 0;
    final s = left.inSeconds.clamp(0, 1 << 30);
    final text = late ? (widget.lateText ?? tx('A little longer', 'تھوڑی دیر اور')) : '${s ~/ 60}:${(s % 60).toString().padLeft(2, '0')}';
    double? used;
    if (widget.start != null) {
      final total = widget.due.difference(widget.start!).inMilliseconds;
      used = total <= 0 ? 1 : (now.difference(widget.start!).inMilliseconds / total).clamp(0.0, 1.0);
    }
    final urgent = late || (used ?? 0) > 0.75;
    return Semantics(
      liveRegion: true,
      label: '${widget.label}: $text',
      child: Card(
        color: urgent ? const Color(0xFFFFF1EE) : null,
        child: Padding(
          padding: const EdgeInsets.all(14),
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Row(children: [
              Icon(Icons.timer_outlined, color: urgent ? SkColors.brand : SkColors.plum),
              const SizedBox(width: 8),
              Expanded(child: Text(widget.label, style: const TextStyle(fontWeight: FontWeight.w700))),
              Text(text,
                  style: TextStyle(
                      fontSize: late ? 15 : 24,
                      fontWeight: FontWeight.w900,
                      fontFeatures: const [FontFeature.tabularFigures()],
                      color: urgent ? SkColors.brand : SkColors.plum)),
            ]),
            if (used != null) ...[
              const SizedBox(height: 8),
              ClipRRect(
                borderRadius: BorderRadius.circular(6),
                child: LinearProgressIndicator(value: used, minHeight: 6, color: urgent ? SkColors.brand : SkColors.ok, backgroundColor: SkColors.line),
              ),
            ],
          ]),
        ),
      ),
    );
  }
}
