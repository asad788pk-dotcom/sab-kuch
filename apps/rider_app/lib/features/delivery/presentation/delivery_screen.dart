import 'package:flutter/material.dart';
import 'package:flutter_core/flutter_core.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../offers/domain/models.dart';
import '../../shift/application/shift_controller.dart';

/// One job, as in the Figma rider screens:
///  R2 pickup checklist (sealed pack, bill, count) -> R3 ride to the customer with a timer ->
///  R4 4-digit code keypad -> R5 delivered summary (earning + cash collected).
class DeliveryScreen extends ConsumerStatefulWidget {
  const DeliveryScreen({super.key, required this.jobId});
  final String jobId;
  @override
  ConsumerState<DeliveryScreen> createState() => _DeliveryScreenState();
}

class _DeliveryScreenState extends ConsumerState<DeliveryScreen> {
  String _code = '';
  bool _busy = false;
  String? _error;
  final _checks = <bool>[false, false, false];
  /// Kept so the "delivered" screen can show what was earned after the job leaves the list.
  Job? _last;
  bool _done = false;

  Future<void> _do(Future<void> Function() f) async {
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await f();
    } catch (e) {
      setState(() => _error = '$e'.startsWith('Exception: ') ? '$e'.substring(11) : friendlyError(e));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  void _key(String k) {
    if (_busy) return;
    setState(() {
      _error = null;
      if (k == '<') {
        if (_code.isNotEmpty) _code = _code.substring(0, _code.length - 1);
      } else if (_code.length < 4) {
        _code += k;
      }
    });
  }

  @override
  Widget build(BuildContext context) {
    final s = ref.watch(shiftProvider);
    final job = s.jobs.where((j) => j.id == widget.jobId).firstOrNull;
    final c = ref.read(shiftProvider.notifier);
    if (job == null) return _Delivered(job: _done ? _last : null);
    _last = job;
    final me = s.me;
    return Scaffold(
      appBar: AppBar(title: Text('Order #${job.number}')),
      body: ListView(padding: const EdgeInsets.fromLTRB(16, 0, 16, 24), children: [
        if (job.timerDue != null)
          LiveCountdown(key: ValueKey(job.status), label: job.timerLabel, due: job.timerDue!, start: job.timerStart, lateText: 'Der ho rahi hai'),
        const SizedBox(height: 8),
        ClipRRect(
          borderRadius: BorderRadius.circular(16),
          child: SizedBox(
            height: 200,
            child: SkMap(
              center: job.pickedUp ? job.drop : job.store,
              zoom: 14,
              route: [if (me != null) me, if (!job.pickedUp) job.store, job.drop],
              markers: [
                if (!job.pickedUp) skPin(job.store, icon: Icons.local_pharmacy, color: SkColors.plum),
                skPin(job.drop, icon: Icons.home, color: SkColors.ok),
                if (me != null) skPin(me, icon: Icons.two_wheeler, color: SkColors.brand, size: 46),
              ],
            ),
          ),
        ),
        _Stop(
          n: 1,
          done: job.pickedUp,
          title: 'Pharmacy: ${job.storeName}',
          lines: [job.storeAddress, if (job.storePhone != null) 'Phone: ${job.storePhone}'],
          action: job.pickedUp ? null : _pickup(job, c),
        ),
        _Stop(
          n: 2,
          done: false,
          active: job.pickedUp,
          title: 'Customer ka ghar',
          lines: [job.address],
          action: !job.pickedUp ? null : _dropoff(job, c),
        ),
        if (_error != null)
          Padding(
            padding: const EdgeInsets.only(top: 10),
            child: Text(_error!, textAlign: TextAlign.center, style: const TextStyle(color: Colors.red, fontWeight: FontWeight.w700)),
          ),
      ]),
    );
  }

  /// R2: the rider checks the sealed pack before leaving the pharmacy.
  Widget _pickup(Job job, ShiftController c) {
    final labels = [
      'Pack seal hai (main ne khola nahi)',
      'Bill pack ke saath hai',
      job.itemCount > 0 ? 'Pack par ${job.itemCount} cheezein likhi hain' : 'Pharmacy ne order number bata diya',
    ];
    final all = _checks.every((x) => x);
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      const Text('Uthane se pehle check karein:', style: TextStyle(fontWeight: FontWeight.w700)),
      for (var i = 0; i < labels.length; i++)
        CheckboxListTile(
          value: _checks[i],
          onChanged: (v) => setState(() => _checks[i] = v ?? false),
          title: Text(labels[i]),
          dense: true,
          contentPadding: EdgeInsets.zero,
          controlAffinity: ListTileControlAffinity.leading,
        ),
      const SizedBox(height: 4),
      FilledButton(
        onPressed: _busy || !all ? null : () => _do(() => c.pickedUp(job)),
        child: Text(all ? 'Pack utha liya, customer ki taraf' : 'Pehle teeno cheezein check karein'),
      ),
    ]);
  }

  /// R3 + R4: cash to collect, then the customer's 4-digit code on a big keypad.
  Widget _dropoff(Job job, ShiftController c) {
    final locked = job.otpTriesLeft <= 0;
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      Container(
        padding: const EdgeInsets.all(12),
        decoration: BoxDecoration(color: job.cashToCollect > 0 ? SkColors.okBg : SkColors.screen, borderRadius: BorderRadius.circular(12)),
        child: Row(children: [
          Icon(Icons.payments_outlined, color: job.cashToCollect > 0 ? SkColors.ok : Colors.black45),
          const SizedBox(width: 10),
          Expanded(child: Text(job.cashToCollect > 0 ? 'Customer se cash lein' : 'Payment ho chuki hai', style: const TextStyle(fontWeight: FontWeight.w700))),
          Text(job.cashToCollect > 0 ? rupees(job.cashToCollect) : 'Rs 0',
              style: TextStyle(fontSize: 22, fontWeight: FontWeight.w900, color: job.cashToCollect > 0 ? SkColors.ok : Colors.black45)),
        ]),
      ),
      const SizedBox(height: 12),
      const Text('Customer pack check kar ke aap ko 4 hindson ka code batayega:', style: TextStyle(fontWeight: FontWeight.w700)),
      const SizedBox(height: 10),
      Semantics(
        label: 'Delivery code',
        value: _code,
        child: Row(mainAxisAlignment: MainAxisAlignment.center, children: [
          for (var i = 0; i < 4; i++)
            Container(
              width: 56,
              height: 64,
              margin: const EdgeInsets.symmetric(horizontal: 6),
              alignment: Alignment.center,
              decoration: BoxDecoration(
                borderRadius: BorderRadius.circular(12),
                border: Border.all(color: i == _code.length ? SkColors.brand : SkColors.line, width: 2),
              ),
              child: Text(i < _code.length ? _code[i] : '', style: const TextStyle(fontSize: 30, fontWeight: FontWeight.w900)),
            ),
        ]),
      ),
      const SizedBox(height: 6),
      Text(locked ? 'Code band ho gaya. Support se rabta karein.' : '${job.otpTriesLeft} koshishein baqi',
          textAlign: TextAlign.center, style: TextStyle(color: locked || job.otpTriesLeft <= 2 ? Colors.red : Colors.black54)),
      const SizedBox(height: 8),
      _Keypad(onKey: locked ? null : _key),
      const SizedBox(height: 10),
      FilledButton(
        style: FilledButton.styleFrom(backgroundColor: SkColors.ok, minimumSize: const Size.fromHeight(52)),
        onPressed: _busy || locked || _code.length != 4
            ? null
            : () => _do(() async {
                  try {
                    _last = job;
                    await c.deliver(job, _code);
                    _done = true;
                  } catch (_) {
                    _code = '';
                    await c.refresh(); // fresh "tries left"
                    rethrow;
                  }
                }),
        child: Text(_busy ? 'Check ho raha hai…' : 'Deliver ho gaya'),
      ),
      const SizedBox(height: 10),
      const Text('Code sirf customer se samne poochein. Phone ya SMS par code na maangein.',
          textAlign: TextAlign.center, style: TextStyle(fontSize: 12, color: Colors.black54)),
    ]);
  }
}

class _Keypad extends StatelessWidget {
  const _Keypad({required this.onKey});
  final void Function(String)? onKey;

  @override
  Widget build(BuildContext context) {
    Widget b(String k) => Expanded(
          child: Padding(
            padding: const EdgeInsets.all(4),
            child: SizedBox(
              height: 52,
              child: k.isEmpty
                  ? const SizedBox()
                  : OutlinedButton(
                      onPressed: onKey == null ? null : () => onKey!(k),
                      child: k == '<'
                          ? const Icon(Icons.backspace_outlined, semanticLabel: 'Mitayein')
                          : Text(k, style: const TextStyle(fontSize: 22, fontWeight: FontWeight.w800)),
                    ),
            ),
          ),
        );
    return Column(children: [
      for (final row in const [['1', '2', '3'], ['4', '5', '6'], ['7', '8', '9'], ['', '0', '<']]) Row(children: [for (final k in row) b(k)]),
    ]);
  }
}

/// R5: shown once the code was right and the job left the list.
class _Delivered extends ConsumerWidget {
  const _Delivered({this.job});
  final Job? job;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final j = job;
    return Scaffold(
      appBar: AppBar(automaticallyImplyLeading: false),
      body: Center(
        child: Padding(
          padding: const EdgeInsets.all(24),
          child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            const Icon(Icons.check_circle, color: SkColors.ok, size: 88),
            const SizedBox(height: 10),
            const Text('Order deliver ho gaya. Shabash!', textAlign: TextAlign.center, style: TextStyle(fontSize: 22, fontWeight: FontWeight.w900)),
            if (j != null) ...[
              const SizedBox(height: 18),
              Card(
                child: Padding(
                  padding: const EdgeInsets.all(14),
                  child: Column(children: [
                    _line('Order', '#${j.number}'),
                    _line('Aap ki kamai', rupees(j.riderFee), color: SkColors.ok),
                    if (j.cashToCollect > 0) _line('Cash jo aap ke paas hai', rupees(j.cashToCollect), color: SkColors.plum),
                  ]),
                ),
              ),
              if (j.cashToCollect > 0)
                const Padding(
                  padding: EdgeInsets.only(top: 6),
                  child: Text('Yeh cash shift ke baad office / app ke zariye jama karwayein.', textAlign: TextAlign.center, style: TextStyle(color: Colors.black54)),
                ),
            ],
            const SizedBox(height: 18),
            FilledButton(onPressed: () => context.go('/'), child: const Text('Agla order')),
          ]),
        ),
      ),
    );
  }

  Widget _line(String a, String b, {Color? color}) => Padding(
        padding: const EdgeInsets.symmetric(vertical: 4),
        child: Row(children: [
          Expanded(child: Text(a)),
          Text(b, style: TextStyle(fontWeight: FontWeight.w900, fontSize: 18, color: color)),
        ]),
      );
}

class _Stop extends StatelessWidget {
  const _Stop({required this.n, required this.done, this.active = true, required this.title, required this.lines, this.action});
  final int n;
  final bool done, active;
  final String title;
  final List<String> lines;
  final Widget? action;

  @override
  Widget build(BuildContext context) => Opacity(
        opacity: active || done ? 1 : .5,
        child: Card(
          child: Padding(
            padding: const EdgeInsets.all(14),
            child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
              Row(children: [
                CircleAvatar(radius: 14, backgroundColor: done ? SkColors.ok : SkColors.brand, child: done ? const Icon(Icons.check, size: 16, color: Colors.white) : Text('$n', style: const TextStyle(color: Colors.white))),
                const SizedBox(width: 10),
                Expanded(child: Text(title, style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 16))),
              ]),
              const SizedBox(height: 6),
              for (final l in lines) Text(l),
              if (action != null) ...[const SizedBox(height: 12), action!],
            ]),
          ),
        ),
      );
}
