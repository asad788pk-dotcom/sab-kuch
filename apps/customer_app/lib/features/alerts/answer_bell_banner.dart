import 'dart:math' as math;

import 'package:flutter/material.dart';
import 'package:flutter_core/flutter_core.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../pharmacy_rx/domain/models.dart' show rupees;
import 'answer_bell.dart';
import 'waiting_answer.dart';

/// Sits over every screen of the open app while a bill rings: who sent it, the total, and the two answers.
/// "Bill dekhein" opens the bill (the bell is quiet while it is open); "Rad karein" asks once, then says no.
class AnswerBellBanner extends ConsumerWidget {
  const AnswerBellBanner({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final s = ref.watch(answerBellProvider);
    final ringing = s.ringing;
    if (!s.foreground || ringing.isEmpty) return const SizedBox.shrink();
    final a = ringing.first;
    return Align(
      alignment: Alignment.bottomCenter,
      child: SafeArea(
        minimum: const EdgeInsets.all(12),
        // On a laptop the card keeps a phone-like width at the bottom centre instead of stretching across.
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 560),
          child: _Card(key: ValueKey(a.key), a: a, more: ringing.length - 1),
        ),
      ),
    );
  }
}

class _Card extends ConsumerStatefulWidget {
  const _Card({super.key, required this.a, required this.more});
  final WaitingAnswer a;
  final int more;
  @override
  ConsumerState<_Card> createState() => _CardState();
}

class _CardState extends ConsumerState<_Card> with SingleTickerProviderStateMixin {
  late final AnimationController _shake = AnimationController(vsync: this, duration: const Duration(milliseconds: 700))..repeat();
  bool _confirm = false, _busy = false;
  String? _error;

  @override
  void dispose() {
    _shake.dispose();
    super.dispose();
  }

  Future<void> _reject() async {
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await ref.read(answerBellProvider.notifier).reject(widget.a);
    } catch (e) {
      if (mounted) setState(() => _error = friendlyError(e));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final a = widget.a;
    final bell = ref.read(answerBellProvider.notifier);
    return Semantics(
      liveRegion: true,
      child: Material(
        elevation: 14,
        shadowColor: Colors.black54,
        borderRadius: BorderRadius.circular(20),
        color: Colors.white,
        child: AnimatedBuilder(
          // A border that keeps changing colour while the bill waits (stops with the bell).
          animation: _shake,
          builder: (_, child) => DecoratedBox(
            decoration: BoxDecoration(
              borderRadius: BorderRadius.circular(20),
              border: Border.all(
                  width: 3,
                  color: Color.lerp(SkColors.brand, const Color(0xFFF5A300), (math.sin(_shake.value * math.pi * 2) + 1) / 2)!),
            ),
            child: child,
          ),
          child: Padding(
            padding: const EdgeInsets.fromLTRB(14, 12, 14, 12),
            child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
              Row(children: [
                AnimatedBuilder(
                  animation: _shake,
                  builder: (_, child) => Transform.rotate(angle: math.sin(_shake.value * math.pi * 6) * 0.22, child: child),
                  child: const CircleAvatar(
                    radius: 22,
                    backgroundColor: SkColors.brand,
                    child: Icon(Icons.notifications_active, color: Colors.white, size: 26),
                  ),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Text(a.isChange ? 'Pharmacy ne bill badla hai' : 'Pharmacy ne bill bheja hai',
                        style: const TextStyle(fontWeight: FontWeight.w900, fontSize: 16)),
                    Text(
                        [
                          a.storeName,
                          if (a.isChange && a.orderNumber != null) 'Order ${a.orderNumber}',
                        ].join(' · '),
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: const TextStyle(color: Colors.black54)),
                  ]),
                ),
                Text(rupees(a.total), style: const TextStyle(fontWeight: FontWeight.w900, fontSize: 20, color: SkColors.brand)),
              ]),
              if (widget.more > 0)
                Padding(
                  padding: const EdgeInsets.only(top: 4),
                  child: Text('+${widget.more} aur bill intezar mein',
                      style: const TextStyle(color: SkColors.plum, fontWeight: FontWeight.w700)),
                ),
              if (_confirm)
                Padding(
                  padding: const EdgeInsets.only(top: 8),
                  child: Text(
                      a.isChange
                          ? 'Naya bill na manne par yeh order cancel ho jayega. Pakka?'
                          : 'Is pharmacy ka bill rad karein? Doosri pharmacies ke bill phir bhi aa sakte hain.',
                      style: const TextStyle(fontWeight: FontWeight.w600)),
                ),
              if (_error != null)
                Padding(
                  padding: const EdgeInsets.only(top: 6),
                  child: Text(_error!, style: TextStyle(color: Theme.of(context).colorScheme.error)),
                ),
              const SizedBox(height: 10),
              Row(
                  children: _confirm
                      ? [
                          Expanded(
                              child: OutlinedButton(
                                  onPressed: _busy ? null : () => setState(() => _confirm = false), child: const Text('Wapas'))),
                          const SizedBox(width: 10),
                          Expanded(
                            child: FilledButton(
                              style: FilledButton.styleFrom(backgroundColor: Theme.of(context).colorScheme.error),
                              onPressed: _busy ? null : _reject,
                              child: Text(_busy ? 'Ho raha hai…' : 'Haan, rad karein'),
                            ),
                          ),
                        ]
                      : [
                          Expanded(
                              child: OutlinedButton(
                                  onPressed: () => setState(() => _confirm = true),
                                  child: Text(a.isChange ? 'Na manein' : 'Rad karein'))),
                          const SizedBox(width: 10),
                          Expanded(
                              flex: 2,
                              child: FilledButton.icon(
                                  onPressed: () => bell.open(a),
                                  icon: const Icon(Icons.receipt_long),
                                  label: const Text('Bill dekhein'))),
                        ]),
            ]),
          ),
        ),
      ),
    );
  }
}
