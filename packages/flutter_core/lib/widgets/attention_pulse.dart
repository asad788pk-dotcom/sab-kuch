import 'package:flutter/material.dart';

import '../theme/app_theme.dart';

/// Makes something new impossible to miss: a thick border and soft background that cycle through
/// brand orange, amber and green, with a gentle size pulse, for [duration] (default 10 s), then a
/// steady orange border stays. Phones set to "remove animations" get the steady border only.
class AttentionPulse extends StatefulWidget {
  const AttentionPulse({super.key, required this.child, this.active = true, this.duration = const Duration(seconds: 10), this.radius = 16});
  final Widget child;
  final bool active;
  final Duration duration;
  final double radius;

  @override
  State<AttentionPulse> createState() => _AttentionPulseState();
}

class _AttentionPulseState extends State<AttentionPulse> with SingleTickerProviderStateMixin {
  late final AnimationController _c = AnimationController(vsync: this, duration: const Duration(milliseconds: 900));
  bool _done = false;

  static const _colors = [SkColors.brand, Color(0xFFF5A300), SkColors.ok];

  @override
  void initState() {
    super.initState();
    if (widget.active) _start();
  }

  @override
  void didUpdateWidget(AttentionPulse old) {
    super.didUpdateWidget(old);
    if (widget.active && !old.active) _start();
    if (!widget.active && old.active) _c.stop();
  }

  void _start() {
    _done = false;
    _c.repeat();
    Future<void>.delayed(widget.duration, () {
      if (!mounted) return;
      _c.stop();
      setState(() => _done = true);
    });
  }

  @override
  void dispose() {
    _c.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    if (!widget.active) return widget.child;
    final still = _done || MediaQuery.of(context).disableAnimations;
    if (still) {
      return DecoratedBox(
        decoration: BoxDecoration(borderRadius: BorderRadius.circular(widget.radius), border: Border.all(color: SkColors.brand, width: 3)),
        child: widget.child,
      );
    }
    return AnimatedBuilder(
      animation: _c,
      builder: (context, child) {
        // 0..1 per beat; the colour moves on every beat, the size breathes inside each beat.
        final beat = DateTime.now().millisecondsSinceEpoch ~/ 900;
        final color = _colors[beat % _colors.length];
        final t = _c.value < .5 ? _c.value * 2 : (1 - _c.value) * 2;
        return Transform.scale(
          scale: 1 + .03 * t,
          child: DecoratedBox(
            decoration: BoxDecoration(
              borderRadius: BorderRadius.circular(widget.radius),
              border: Border.all(color: color, width: 3 + 2 * t),
              color: color.withValues(alpha: .10 + .12 * t),
              boxShadow: [BoxShadow(color: color.withValues(alpha: .45 * t), blurRadius: 18 * t, spreadRadius: 2 * t)],
            ),
            child: child,
          ),
        );
      },
      child: widget.child,
    );
  }
}
