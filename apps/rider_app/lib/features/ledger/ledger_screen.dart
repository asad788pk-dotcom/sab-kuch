import 'package:flutter/material.dart';
import 'package:flutter_core/flutter_core.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../app/config.dart';
import '../../app/providers.dart';
import '../offers/domain/models.dart';

/// "Mera hisaab": today's (or any day's) deliveries, earnings, cash taken and cash handed in.
class LedgerScreen extends ConsumerStatefulWidget {
  const LedgerScreen({super.key});
  @override
  ConsumerState<LedgerScreen> createState() => _LedgerScreenState();
}

class _LedgerScreenState extends ConsumerState<LedgerScreen> {
  int _days = 1; // 1 = aaj, 7 = hafta, 30 = mahina
  Map<String, dynamic>? _data;
  String? _error;
  bool _loading = false;

  static String _pkDate(DateTime t) => t.toUtc().add(const Duration(hours: 5)).toIso8601String().substring(0, 10);

  Future<void> _load() async {
    if (demoMode) {
      setState(() => _error = tx('The account is not shown in demo mode.', 'ڈیمو میں حساب نہیں دکھتا۔'));
      return;
    }
    setState(() { _loading = true; _error = null; });
    try {
      final now = DateTime.now();
      final r = await ref.read(apiClientProvider).dio.get('/rider/ledger', queryParameters: {
        'from': _pkDate(now.subtract(Duration(days: _days - 1))),
        'to': _pkDate(now),
      });
      if (!mounted) return;
      setState(() => _data = Map<String, dynamic>.from(r.data as Map));
    } catch (e) {
      if (mounted) setState(() => _error = tx('The account did not load. Pull down to try again.', 'حساب لوڈ نہیں ہوا۔ نیچے کھینچ کر دوبارہ کوشش کریں۔'));
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  @override
  void initState() {
    super.initState();
    _load();
  }

  static num _n(dynamic v) => v is num ? v : num.tryParse('$v') ?? 0;
  static String _time(dynamic v) {
    if (v == null) return '—';
    final t = DateTime.tryParse('$v');
    if (t == null) return '—';
    final pk = t.toUtc().add(const Duration(hours: 5));
    final h = pk.hour % 12 == 0 ? 12 : pk.hour % 12;
    final m = pk.minute.toString().padLeft(2, '0');
    return '${pk.day}/${pk.month} $h:$m ${pk.hour < 12 ? 'AM' : 'PM'}';
  }

  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context).textTheme;
    final d = _data;
    final s = d == null ? null : Map<String, dynamic>.from(d['summary'] as Map);
    final list = d == null ? const <dynamic>[] : (d['deliveries'] as List? ?? const <dynamic>[]);
    return Scaffold(
      appBar: AppBar(title: Text(tx('My account', 'میرا حساب')), actions: const [LangButton(compact: true)]),
      body: RefreshIndicator(
        onRefresh: _load,
        child: ListView(padding: const EdgeInsets.all(16), children: [
          Wrap(spacing: 8, children: [
            for (final o in [[1, tx('Today', 'آج')], [7, tx('7 days', '7 دن')], [30, tx('30 days', '30 دن')]])
              ChoiceChip(
                label: Text(o[1] as String),
                selected: _days == o[0],
                onSelected: (_) { setState(() => _days = o[0] as int); _load(); },
              ),
          ]),
          const SizedBox(height: 12),
          if (_loading && d == null) const Center(child: Padding(padding: EdgeInsets.all(24), child: CircularProgressIndicator())),
          if (_error != null) Text(_error!, style: const TextStyle(color: SkColors.brand)),
          if (s != null) ...[
            Card(
              child: Padding(
                padding: const EdgeInsets.all(14),
                child: Column(children: [
                  Row(children: [
                    Expanded(child: _Fig(tx('Deliveries', 'ڈیلیوریاں'), '${_n(s['deliveries'])}')),
                    Expanded(child: _Fig(tx('Earnings', 'کمائی'), rupees(_n(s['earnings'])))),
                  ]),
                  const SizedBox(height: 10),
                  Row(children: [
                    Expanded(child: _Fig(tx('Cash taken from customers', 'کسٹمرز سے کیش لیا'), rupees(_n(s['cashCollected'])))),
                    Expanded(child: _Fig(tx('Deposited (verified)', 'جمع کروایا (تصدیق شدہ)'), rupees(_n(s['depositedVerified'])))),
                  ]),
                  const SizedBox(height: 10),
                  Row(children: [
                    Expanded(child: _Fig(tx('Company cash with you now', 'ابھی آپ کے پاس کمپنی کا کیش'), rupees(_n(s['cashInHand'])))),
                    Expanded(child: _Fig(tx('Payout received', 'ادائیگی ملی'), rupees(_n(s['paidOut'])))),
                  ]),
                ]),
              ),
            ),
            const SizedBox(height: 8),
            Text(tx('Every delivery', 'ہر ڈیلیوری'), style: t.titleMedium!.copyWith(fontWeight: FontWeight.w800)),
            if (list.isEmpty)
              Padding(padding: EdgeInsets.symmetric(vertical: 20), child: Text(tx('No deliveries in this period.', 'اس مدت میں کوئی ڈیلیوری نہیں۔'), style: TextStyle(color: Colors.black54))),
            for (final raw in list)
              Builder(builder: (_) {
                final x = Map<String, dynamic>.from(raw as Map);
                return Card(
                  child: ListTile(
                    title: Text('#${x['order_number']} · ${rupees(_n(x['earning']))} kamai', style: const TextStyle(fontWeight: FontWeight.w700)),
                    subtitle: Text(
                      tx("Picked up: ${x['pickup_from'] ?? ''} · ${_time(x['picked_up_at'])}\nDelivered: ${_time(x['delivered_at'])}${x['ride_minutes'] != null ? ' (${x['ride_minutes']} min)' : ''}\nCash: ${rupees(_n(x['cash_collected']))} · ${x['cash_status'] ?? ''}", "اٹھایا: ${x['pickup_from'] ?? ''} · ${_time(x['picked_up_at'])}\nپہنچایا: ${_time(x['delivered_at'])}${x['ride_minutes'] != null ? ' (${x['ride_minutes']} منٹ)' : ''}\nکیش: ${rupees(_n(x['cash_collected']))} · ${x['cash_status'] ?? ''}"),
                    ),
                    isThreeLine: true,
                  ),
                );
              }),
          ],
        ]),
      ),
    );
  }
}

class _Fig extends StatelessWidget {
  const _Fig(this.label, this.value);
  final String label, value;
  @override
  Widget build(BuildContext context) => Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text(label, style: const TextStyle(color: Colors.black54, fontSize: 13)),
        Text(value, style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w900)),
      ]);
}
