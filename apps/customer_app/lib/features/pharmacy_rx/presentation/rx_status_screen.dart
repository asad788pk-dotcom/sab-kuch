import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_core/flutter_core.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../app/providers.dart';
import '../domain/models.dart';

/// Live status of one prescription: AI reading -> pharmacies -> quotations.
/// Refreshes every 2 seconds until the request is closed.
/// (The server also pushes rx.status / rx.quotation_received on the socket;
/// wiring that in will make updates instant, polling is the safe fallback.)
class RxStatusScreen extends ConsumerStatefulWidget {
  const RxStatusScreen({super.key, required this.requestId});
  final String requestId;
  @override
  ConsumerState<RxStatusScreen> createState() => _RxStatusScreenState();
}

class _RxStatusScreenState extends ConsumerState<RxStatusScreen> {
  RxRequest? _rx;
  String? _error;
  Timer? _timer;

  @override
  void initState() {
    super.initState();
    _load();
    _timer = Timer.periodic(const Duration(seconds: 2), (_) => _load());
  }

  @override
  void dispose() {
    _timer?.cancel();
    super.dispose();
  }

  Future<void> _load() async {
    try {
      final rx = await ref.read(rxRepositoryProvider).get(widget.requestId);
      if (!mounted) return;
      setState(() {
        _rx = rx;
        _error = null;
      });
      if (rx.status.isFinal) _timer?.cancel();
    } catch (e) {
      if (mounted) setState(() => _error = friendlyError(e));
    }
  }

  @override
  Widget build(BuildContext context) {
    final rx = _rx;
    return Scaffold(
      appBar: AppBar(title: Text(switch (rx?.kind) {
        RxKind.medicineList => 'Aap ki dawai list',
        RxKind.medicinePhoto => 'Dawai ki photo',
        _ => 'Aap ka nuskha',
      })),
      body: rx == null
          ? Center(child: _error != null ? Text(_error!) : const CircularProgressIndicator())
          : RefreshIndicator(
              onRefresh: _load,
              child: ListView(padding: const EdgeInsets.fromLTRB(16, 0, 16, 24), children: [
                _Timeline(status: rx.status, kind: rx.kind, quotes: rx.quotations.length, aiFailed: rx.aiError != null && rx.extraction == null, aiReading: rx.aiReading),
                if (rx.timer != null && !rx.status.isFinal) LiveCountdown(label: rx.timer!.label, due: rx.timer!.due, lateText: 'Bas thori der'),
                if (rx.pharmacies.isNotEmpty && !rx.status.isFinal) _Pharmacies(list: rx.pharmacies, requestId: rx.id),
                if (rx.notAPrescription && rx.status != RxStatus.expired)
                  const _Banner(
                    color: SkColors.warn,
                    text: 'AI ko yeh photo nuskha nahi lagi. Pharmacist phir bhi dekhega; behtar hai saaf photo dobara lagayein.',
                  )
                else if (!rx.status.isFinal && rx.quotations.isEmpty && (rx.status == RxStatus.ocrFailed || (rx.aiError != null && rx.extraction == null)))
                  const _Banner(
                    color: SkColors.warn,
                    text: 'AI photo saaf nahi parh saka. Pharmacist khud photo dekh kar qeemat bhejega, ya nayi saaf photo lagayein.',
                  ),
                if (rx.status == RxStatus.expired && rx.sentToPharmacies == 0)
                  const _Banner(color: Colors.black54, text: 'Aap ke pate ke qareeb (5 km) abhi koi khuli pharmacy nahi mili. Pata check karein ya thori der baad dobara bhejein.')
                else if (rx.status == RxStatus.expired)
                  const _Banner(color: Colors.black54, text: 'Waqt khatam ho gaya, kisi pharmacy ne jawab nahi diya. Dobara bhejein.'),
                if (rx.quotations.isNotEmpty) ...[
                  const SizedBox(height: 16),
                  Text('Pharmacies ki qeematein (${rx.quotations.length})', style: Theme.of(context).textTheme.titleMedium!.copyWith(fontWeight: FontWeight.w800)),
                  for (final (i, q) in rx.quotations.indexed)
                    _QuoteCard(q: q, requestId: rx.id, cheapest: i == 0 && rx.quotations.length > 1, enabled: rx.status == RxStatus.quoted),
                ],
                if (rx.extraction != null) ...[
                  const SizedBox(height: 16),
                  Text(rx.kind == RxKind.medicineList ? 'Aap ki list' : 'AI ne yeh dawaiyan parhi', style: Theme.of(context).textTheme.titleMedium!.copyWith(fontWeight: FontWeight.w800)),
                  if (rx.extraction!.doctorName != null) Text(rx.extraction!.doctorName!, style: const TextStyle(color: Colors.black54)),
                  for (final m in rx.extraction!.medicines) _MedicineTile(m: m),
                  const Padding(
                    padding: EdgeInsets.only(top: 8),
                    child: Text('Pharmacist har dawai khud check kar ke tasdeeq karega.', style: TextStyle(color: Colors.black54)),
                  ),
                ],
              ]),
            ),
    );
  }
}

class _Timeline extends StatelessWidget {
  const _Timeline({required this.status, required this.quotes, this.kind = RxKind.prescription, this.aiFailed = false, this.aiReading = false});
  final RxStatus status;
  final RxKind kind;
  final int quotes;
  final bool aiFailed;
  /// Sent to pharmacies already; the AI lines are still coming.
  final bool aiReading;

  @override
  Widget build(BuildContext context) {
    final stage = switch (status) {
      RxStatus.uploaded || RxStatus.ocrProcessing => 1,
      RxStatus.ocrDone || RxStatus.ocrFailed => 2,
      RxStatus.broadcasted => 3,
      _ => 4,
    };
    final what = kind == RxKind.medicinePhoto ? 'dawai ka naam' : 'nuskha';
    final labels = [
      kind == RxKind.medicineList ? 'List mil gayi' : 'Photo mil gayi',
      kind == RxKind.medicineList
          ? 'Aap ne khud likha, AI ki zaroorat nahi'
          : stage <= 1 || aiReading ? 'AI $what parh raha hai' : (aiFailed ? 'AI parh nahi saka, pharmacist khud parhega' : 'AI ne $what parh liya'),
      'Qareeb ki pharmacies ko bheja',
      'Qeematein aa gayin',
    ];
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(14),
        child: Column(children: [
          for (var i = 0; i < labels.length; i++)
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 5),
              child: Row(children: [
                if (i == 1 && aiReading && stage > 1)
                  const SizedBox(width: 24, height: 24, child: Padding(padding: EdgeInsets.all(3), child: CircularProgressIndicator(strokeWidth: 2.5)))
                else if (i == 1 && aiFailed && stage > 1)
                  const Icon(Icons.info, color: SkColors.warn)
                else
                Icon(
                  i < stage ? Icons.check_circle : (i == stage ? Icons.radio_button_checked : Icons.radio_button_unchecked),
                  color: i < stage ? SkColors.ok : (i == stage ? SkColors.brand : Colors.black26),
                ),
                const SizedBox(width: 10),
                Expanded(child: Text(i == 3 && quotes > 0 ? '$quotes pharmacy ne qeemat bheji' : labels[i],
                    style: TextStyle(color: i <= stage ? Colors.black87 : Colors.black38))),
                if (i == stage && !status.isFinal) const SizedBox(width: 16, height: 16, child: CircularProgressIndicator(strokeWidth: 2)),
              ]),
            ),
        ]),
      ),
    );
  }
}

/// Live list: each pharmacy that got the request and what it is doing right now.
class _Pharmacies extends StatelessWidget {
  const _Pharmacies({required this.list, required this.requestId});
  final List<RxPharmacy> list;
  final String requestId;

  @override
  Widget build(BuildContext context) => Card(
        child: Padding(
          padding: const EdgeInsets.all(14),
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text('${list.length} qareeb ki pharmacy ko bheja', style: const TextStyle(fontWeight: FontWeight.w800)),
            const SizedBox(height: 6),
            for (final p in list.take(6))
              Padding(
                padding: const EdgeInsets.symmetric(vertical: 3),
                child: Row(children: [
                  Icon(
                    switch (p.state) { 'quoted' => Icons.check_circle, 'pricing' => Icons.edit_note, 'waiting' => Icons.hourglass_top, _ => Icons.cancel_outlined },
                    size: 20,
                    color: switch (p.state) { 'quoted' => SkColors.ok, 'pricing' || 'waiting' => SkColors.brand, _ => Colors.black38 },
                  ),
                  const SizedBox(width: 8),
                  Expanded(child: Text('${p.name} · ${(p.distanceM / 1000).toStringAsFixed(1)} km', overflow: TextOverflow.ellipsis)),
                  Text(p.stateLabel, style: const TextStyle(color: Colors.black54, fontSize: 13)),
                  if (p.canChat)
                    IconButton(
                      tooltip: '${p.name} se baat karein',
                      onPressed: () => context.push('/rx/$requestId/chat/${p.storeId}', extra: p.name),
                      icon: Badge(isLabelVisible: p.unread > 0, label: Text('${p.unread}'), child: const Icon(Icons.chat_bubble_outline, color: SkColors.plum)),
                    ),
                ]),
              ),
          ]),
        ),
      );
}

class _MedicineTile extends StatelessWidget {
  const _MedicineTile({required this.m});
  final ExtractedMedicine m;

  @override
  Widget build(BuildContext context) {
    final low = !m.typedByCustomer && m.confidence < 0.8;
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(12),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Row(children: [
            Expanded(child: Text(m.title, style: const TextStyle(fontWeight: FontWeight.w700))),
            if (!m.typedByCustomer) Text('${(m.confidence * 100).round()}%', style: const TextStyle(color: Colors.black54)),
          ]),
          if (m.howToTake.isNotEmpty) Text(m.howToTake, style: const TextStyle(color: Colors.black54)),
          if (!m.typedByCustomer) const SizedBox(height: 6),
          if (!m.typedByCustomer) ClipRRect(
            borderRadius: BorderRadius.circular(9),
            child: LinearProgressIndicator(
              value: m.confidence,
              minHeight: 6,
              color: low ? SkColors.warn : SkColors.ok,
              backgroundColor: SkColors.line,
            ),
          ),
          if (low) const Padding(
            padding: EdgeInsets.only(top: 4),
            child: Text('Thora dhundla hai, pharmacist khaas tor par dekhega', style: TextStyle(color: SkColors.warn, fontSize: 13)),
          ),
        ]),
      ),
    );
  }
}

class _QuoteCard extends StatelessWidget {
  const _QuoteCard({required this.q, required this.requestId, required this.cheapest, required this.enabled});
  final Quotation q;
  final String requestId;
  final bool cheapest, enabled;

  @override
  Widget build(BuildContext context) {
    return Card(
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(16),
        side: BorderSide(color: cheapest ? SkColors.ok : SkColors.line, width: cheapest ? 2 : 1),
      ),
      child: InkWell(
        borderRadius: BorderRadius.circular(16),
        onTap: enabled ? () => context.push('/quote?rx=$requestId', extra: q) : null,
        child: Padding(
          padding: const EdgeInsets.all(14),
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Row(children: [
              Expanded(child: Text(q.storeName, style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 16))),
              Text(rupees(q.total), style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 16)),
            ]),
            const SizedBox(height: 4),
            Text([
              '${(q.distanceM / 1000).toStringAsFixed(1)} km',
              if (q.etaMinutes != null) '${q.etaMinutes} min',
              if (q.rating != null) q.rating! > 0 ? '★ ${q.rating!.toStringAsFixed(1)}' : 'Nayi pharmacy',
            ].join(' · '), style: const TextStyle(color: Colors.black54)),
            const SizedBox(height: 6),
            Wrap(spacing: 6, children: [
              if (cheapest) const Chip(label: Text('Sab se sasta'), backgroundColor: SkColors.okBg),
              if (q.hasSubstitute) const Chip(label: Text('Mutabadil dawai')),
              if (q.missing > 0) Chip(label: Text('${q.missing} dawai nahi')),
            ]),
          ]),
        ),
      ),
    );
  }
}

class _Banner extends StatelessWidget {
  const _Banner({required this.color, required this.text});
  final Color color;
  final String text;
  @override
  Widget build(BuildContext context) => Card(
        color: color.withValues(alpha: .1),
        child: Padding(padding: const EdgeInsets.all(14), child: Text(text, style: TextStyle(color: color))),
      );
}
