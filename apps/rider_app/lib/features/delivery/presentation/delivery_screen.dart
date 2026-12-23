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
      appBar: AppBar(title: Text(tx('Order #${job.number}', 'آرڈر #${job.number}'))),
      body: ListView(padding: const EdgeInsets.fromLTRB(16, 0, 16, 24), children: [
        if (job.timerDue != null)
          LiveCountdown(key: ValueKey(job.status), label: job.timerLabel, due: job.timerDue!, start: job.timerStart, lateText: tx('Running late', 'دیر ہو رہی ہے')),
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
          title: tx('Shop: ${job.storeName}', 'دکان: ${job.storeName}'),
          lines: [job.storeAddress, tx('If there is a problem, call the SAB KUCH helpline', 'مسئلہ ہو تو SAB KUCH ہیلپ لائن سے بات کریں')],
          action: job.pickedUp ? null : _pickup(job, c),
        ),
        _Stop(
          n: 2,
          done: false,
          active: job.pickedUp,
          title: tx("Customer's home", 'کسٹمر کا گھر'),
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
      tx('The pack is sealed (I did not open it)', 'پیک سیل ہے (میں نے کھولا نہیں)'),
      tx('The bill is with the pack', 'بل پیک کے ساتھ ہے'),
      job.itemCount > 0 ? tx('The pack says ${job.itemCount} items', 'پیک پر ${job.itemCount} چیزیں لکھی ہیں') : tx('The shop told me the order number', 'دکان نے آرڈر نمبر بتا دیا'),
    ];
    final all = _checks.every((x) => x);
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      if (job.advance && job.payStoreAmount > 0)
        _MoneyLine(
          icon: Icons.storefront,
          color: SkColors.warn,
          bg: const Color(0xFFFFF4E5),
          text: tx('Pay the shop in cash (bill minus SAB KUCH commission)', 'دکان کو نقد دیں (بل میں سے SAB KUCH کمیشن کم کر کے)'),
          amount: job.payStoreAmount,
        ),
      Text(tx('Check before picking up:', 'اٹھانے سے پہلے چیک کریں:'), style: TextStyle(fontWeight: FontWeight.w700)),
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
        child: Text(all ? tx('Picked up, heading to the customer', 'پیک اٹھا لیا، کسٹمر کی طرف') : tx('First check all three things', 'پہلے تینوں چیزیں چیک کریں')),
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
          Expanded(child: Text(job.cashToCollect > 0 ? tx('Collect cash from the customer', 'کسٹمر سے کیش لیں') : tx('Already paid', 'ادائیگی ہو چکی ہے'), style: const TextStyle(fontWeight: FontWeight.w700))),
          Text(job.cashToCollect > 0 ? rupees(job.cashToCollect) : 'Rs 0',
              style: TextStyle(fontSize: 22, fontWeight: FontWeight.w900, color: job.cashToCollect > 0 ? SkColors.ok : Colors.black45)),
        ]),
      ),
      if (job.advance && job.companyCut > 0)
        Padding(
          padding: const EdgeInsets.only(top: 8),
          child: Text(
            tx('After delivery ${rupees(job.companyCut)} (commission + delivery, minus your share) comes off your balance. The rest of the cash is yours.',
                'ڈیلیوری کے بعد آپ کے بیلنس سے ${rupees(job.companyCut)} (کمیشن + ڈیلیوری، آپ کا حصہ نکال کر) کٹیں گے۔ باقی کیش آپ کا ہے۔'),
            style: const TextStyle(fontSize: 13, color: Colors.black54),
          ),
        ),
      const SizedBox(height: 12),
      Text(tx('The customer checks the pack and tells you a 4-digit code:', 'کسٹمر پیک چیک کر کے آپ کو 4 ہندسوں کا کوڈ بتائے گا:'), style: TextStyle(fontWeight: FontWeight.w700)),
      const SizedBox(height: 10),
      Semantics(
        label: tx('Delivery code', 'ڈیلیوری کوڈ'),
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
      Text(locked ? tx('The code is locked. Contact support.', 'کوڈ بند ہو گیا۔ سپورٹ سے رابطہ کریں۔') : tx('${job.otpTriesLeft} tries left', '${job.otpTriesLeft} کوششیں باقی'),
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
        child: Text(_busy ? tx('Checking…', 'چیک ہو رہا ہے…') : tx('Delivered', 'ڈیلیور ہو گیا')),
      ),
      const SizedBox(height: 10),
      Text(tx('Ask the customer for the code face to face only. Do not ask for it by phone or SMS.', 'کوڈ صرف کسٹمر سے سامنے پوچھیں۔ فون یا SMS پر کوڈ نہ مانگیں۔'),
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
                          ? Icon(Icons.backspace_outlined, semanticLabel: tx('Delete', 'مٹائیں'))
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
            Text(tx('Order delivered. Well done!', 'آرڈر ڈیلیور ہو گیا۔ شاباش!'), textAlign: TextAlign.center, style: TextStyle(fontSize: 22, fontWeight: FontWeight.w900)),
            if (j != null) ...[
              const SizedBox(height: 18),
              Card(
                child: Padding(
                  padding: const EdgeInsets.all(14),
                  child: Column(children: [
                    _line(tx('Order', 'آرڈر'), '#${j.number}'),
                    _line(tx('Your earnings', 'آپ کی کمائی'), rupees(j.riderFee), color: SkColors.ok),
                    if (j.cashToCollect > 0) _line(tx('Cash with you', 'کیش جو آپ کے پاس ہے'), rupees(j.cashToCollect), color: SkColors.plum),
                  ]),
                ),
              ),
              if (j.cashToCollect > 0)
                Padding(
                  padding: EdgeInsets.only(top: 6),
                  child: Text(tx('Deposit this cash after your shift at the office / through the app.', 'یہ کیش شفٹ کے بعد آفس / ایپ کے ذریعے جمع کروائیں۔'), textAlign: TextAlign.center, style: TextStyle(color: Colors.black54)),
                ),
            ],
            const SizedBox(height: 18),
            FilledButton(onPressed: () => context.go('/'), child: Text(tx('Next order', 'اگلا آرڈر'))),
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

/// One money instruction on a coloured strip: what to do and how much.
class _MoneyLine extends StatelessWidget {
  const _MoneyLine({required this.icon, required this.color, required this.bg, required this.text, required this.amount});
  final IconData icon;
  final Color color, bg;
  final String text;
  final double amount;
  @override
  Widget build(BuildContext context) => Container(
        margin: const EdgeInsets.only(bottom: 10),
        padding: const EdgeInsets.all(12),
        decoration: BoxDecoration(color: bg, borderRadius: BorderRadius.circular(12)),
        child: Row(children: [
          Icon(icon, color: color),
          const SizedBox(width: 10),
          Expanded(child: Text(text, style: const TextStyle(fontWeight: FontWeight.w700))),
          Text(rupees(amount), style: TextStyle(fontSize: 22, fontWeight: FontWeight.w900, color: color)),
        ]),
      );
}
