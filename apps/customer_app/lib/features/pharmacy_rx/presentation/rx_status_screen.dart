import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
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

  /// Quotes already on screen; anything else that arrives is "new": it flashes and pops up.
  final _seen = <String>{};
  final _fresh = <String>{};
  bool _firstLoad = true;
  bool _popupOpen = false;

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
      final arrived = [
        for (final q in rx.quotations)
          if (!_seen.contains(q.id)) q
      ];
      setState(() {
        _rx = rx;
        _error = null;
        for (final q in arrived) {
          _seen.add(q.id);
          if (rx.status == RxStatus.quoted) _fresh.add(q.id);
        }
      });
      if (rx.status.isFinal) _timer?.cancel();
      // A price that arrives while the customer is looking: vibrate + popup, one tap to the bill.
      if (!_firstLoad && arrived.isNotEmpty && rx.status == RxStatus.quoted)
        _announce(arrived.first, rx.id);
      _firstLoad = false;
    } catch (e) {
      if (mounted) setState(() => _error = friendlyError(e));
    }
  }

  Future<void> _announce(Quotation q, String requestId) async {
    HapticFeedback.heavyImpact();
    SystemSound.play(SystemSoundType.alert);
    if (_popupOpen) return;
    _popupOpen = true;
    final go = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        icon: const Icon(Icons.notifications_active,
            color: SkColors.brand, size: 44),
        title: const Text('Nayi qeemat aa gayi!', textAlign: TextAlign.center),
        content: AttentionPulse(
          radius: 14,
          child: Padding(
            padding: const EdgeInsets.all(14),
            child: Row(children: [
              Expanded(
                  child: Text(q.storeName,
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                      style: const TextStyle(
                          fontWeight: FontWeight.w800, fontSize: 17))),
              const SizedBox(width: 10),
              Text(rupees(q.total),
                  style: const TextStyle(
                      fontWeight: FontWeight.w900,
                      fontSize: 22,
                      color: SkColors.brand)),
            ]),
          ),
        ),
        actionsAlignment: MainAxisAlignment.center,
        actions: [
          TextButton(
              onPressed: () => Navigator.pop(ctx, false),
              child: const Text('Baad mein')),
          FilledButton(
              onPressed: () => Navigator.pop(ctx, true),
              child: const Text('Bill dekhein')),
        ],
      ),
    );
    _popupOpen = false;
    if (go == true && mounted) {
      setState(() => _fresh.remove(q.id));
      context.push('/quote?rx=$requestId', extra: q);
    }
  }

  @override
  Widget build(BuildContext context) {
    final rx = _rx;
    return Scaffold(
      appBar: AppBar(
        title: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text('${switch (rx?.kind) {
            RxKind.medicineList => 'Dawai list',
            RxKind.medicinePhoto => 'Dawai ki photo',
            _ => 'Nuskha',
          }} #${widget.requestId.substring(0, 6).toUpperCase()}'),
          if (rx != null)
            Text(
                switch (rx.status) {
                  RxStatus.quoted => 'Qeematein aa gayi hain',
                  RxStatus.accepted => 'Order ban gaya',
                  RxStatus.expired => 'Waqt khatam',
                  RxStatus.cancelled => 'Band',
                  _ => 'Pharmacies ko bhej diya gaya',
                },
                style: const TextStyle(fontSize: 13, color: Colors.black54, fontWeight: FontWeight.w400)),
        ]),
      ),
      body: rx == null
          ? Center(
              child: _error != null
                  ? Text(_error!)
                  : const CircularProgressIndicator())
          : RefreshIndicator(
              onRefresh: _load,
              child: ListView(
                  padding: const EdgeInsets.fromLTRB(16, 0, 16, 24),
                  children: [
                    if (rx.timer != null && !rx.status.isFinal)
                      LiveCountdown(
                          label: rx.timer!.label,
                          due: rx.timer!.due,
                          start: rx.timer!.start,
                          lateText: 'Bas thori der'),
                    if (rx.pharmacies.isNotEmpty && !rx.status.isFinal)
                      _Pharmacies(list: rx.pharmacies, requestId: rx.id),
                    _Timeline(
                        status: rx.status,
                        kind: rx.kind,
                        quotes: rx.quotations.length,
                        aiFailed: rx.aiError != null && rx.extraction == null,
                        aiReading: rx.aiReading),
                    if (!rx.status.isFinal && rx.quotations.isEmpty)
                      const _Banner(
                          color: SkColors.warn,
                          text:
                              'Koi pharmacy waqt par jawab na de to hum khud aur qareeb ki pharmacies ko bhej dete hain.'),
                    if (rx.notAPrescription && rx.status != RxStatus.expired)
                      const _Banner(
                        color: SkColors.warn,
                        text:
                            'AI ko yeh photo nuskha nahi lagi. Pharmacist phir bhi dekhega; behtar hai saaf photo dobara lagayein.',
                      )
                    else if (!rx.status.isFinal &&
                        rx.quotations.isEmpty &&
                        (rx.status == RxStatus.ocrFailed ||
                            (rx.aiError != null && rx.extraction == null)))
                      const _Banner(
                        color: SkColors.warn,
                        text:
                            'AI photo saaf nahi parh saka. Pharmacist khud photo dekh kar qeemat bhejega, ya nayi saaf photo lagayein.',
                      ),
                    if (rx.status == RxStatus.expired &&
                        rx.sentToPharmacies == 0)
                      const _Banner(
                          color: Colors.black54,
                          text:
                              'Aap ke pate ke qareeb (5 km) abhi koi khuli pharmacy nahi mili. Pata check karein ya thori der baad dobara bhejein.')
                    else if (rx.status == RxStatus.expired)
                      const _Banner(
                          color: Colors.black54,
                          text:
                              'Waqt khatam ho gaya, kisi pharmacy ne jawab nahi diya. Dobara bhejein.'),
                    if (rx.quotations.isNotEmpty) ...[
                      const SizedBox(height: 16),
                      Text('Pharmacies ki qeematein (${rx.quotations.length})',
                          style: Theme.of(context)
                              .textTheme
                              .titleMedium!
                              .copyWith(fontWeight: FontWeight.w800)),
                      for (final (i, q) in rx.quotations.indexed)
                        _QuoteCard(
                          q: q,
                          requestId: rx.id,
                          cheapest: i == 0 && rx.quotations.length > 1,
                          enabled: rx.status == RxStatus.quoted,
                          fresh: _fresh.contains(q.id),
                          onOpen: () => setState(() => _fresh.remove(q.id)),
                        ),
                    ],
                    if (rx.extraction != null) ...[
                      const SizedBox(height: 16),
                      Text(
                          rx.kind == RxKind.medicineList
                              ? 'Aap ki list'
                              : 'AI ne yeh dawaiyan parhi',
                          style: Theme.of(context)
                              .textTheme
                              .titleMedium!
                              .copyWith(fontWeight: FontWeight.w800)),
                      if (rx.extraction!.doctorName != null)
                        Text(rx.extraction!.doctorName!,
                            style: const TextStyle(color: Colors.black54)),
                      for (final m in rx.extraction!.medicines)
                        _MedicineTile(m: m),
                      const Padding(
                        padding: EdgeInsets.only(top: 8),
                        child: Text(
                            'Pharmacist har dawai khud check kar ke tasdeeq karega.',
                            style: TextStyle(color: Colors.black54)),
                      ),
                    ],
                  ]),
            ),
    );
  }
}

class _Timeline extends StatelessWidget {
  const _Timeline(
      {required this.status,
      required this.quotes,
      this.kind = RxKind.prescription,
      this.aiFailed = false,
      this.aiReading = false});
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
          : stage <= 1 || aiReading
              ? 'AI $what parh raha hai'
              : (aiFailed
                  ? 'AI parh nahi saka, pharmacist khud parhega'
                  : 'AI ne $what parh liya'),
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
                  const SizedBox(
                      width: 24,
                      height: 24,
                      child: Padding(
                          padding: EdgeInsets.all(3),
                          child: CircularProgressIndicator(strokeWidth: 2.5)))
                else if (i == 1 && aiFailed && stage > 1)
                  const Icon(Icons.info, color: SkColors.warn)
                else
                  Icon(
                    i < stage
                        ? Icons.check_circle
                        : (i == stage
                            ? Icons.radio_button_checked
                            : Icons.radio_button_unchecked),
                    color: i < stage
                        ? SkColors.ok
                        : (i == stage ? SkColors.brand : Colors.black26),
                  ),
                const SizedBox(width: 10),
                Expanded(
                    child: Text(
                        i == 3 && quotes > 0
                            ? '$quotes pharmacy ne qeemat bheji'
                            : labels[i],
                        style: TextStyle(
                            color:
                                i <= stage ? Colors.black87 : Colors.black38))),
                if (i == stage && !status.isFinal)
                  const SizedBox(
                      width: 16,
                      height: 16,
                      child: CircularProgressIndicator(strokeWidth: 2)),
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
  Widget build(BuildContext context) {
    final looking = list.where((p) => p.state == 'waiting' || p.state == 'pricing' || p.state == 'quoted').length;
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(14),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text(looking > 0 ? '$looking qareeb ki pharmacies dekh rahi hain' : '${list.length} qareeb ki pharmacy ko bheja',
              style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 16)),
          const SizedBox(height: 8),
          for (final p in list.take(6))
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 5),
              child: Row(children: [
                Container(
                  width: 38,
                  height: 38,
                  decoration: BoxDecoration(
                      color: p.state == 'declined' || p.state == 'missed' ? SkColors.line : SkColors.okBg, shape: BoxShape.circle),
                  child: Icon(Icons.verified_user_outlined,
                      size: 20, color: p.state == 'declined' || p.state == 'missed' ? Colors.black38 : SkColors.ok),
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Text(p.name, overflow: TextOverflow.ellipsis, style: const TextStyle(fontWeight: FontWeight.w700)),
                    Text('${(p.distanceM / 1000).toStringAsFixed(1)} km · Verified',
                        style: const TextStyle(color: Colors.black54, fontSize: 12)),
                  ]),
                ),
                _StateChip(state: p.state, label: p.stateLabel),
                if (p.canChat)
                  IconButton(
                    tooltip: '${p.name} se baat karein',
                    onPressed: () => context.push('/rx/$requestId/chat/${p.storeId}', extra: p.name),
                    icon: Badge(
                        isLabelVisible: p.unread > 0,
                        label: Text('${p.unread}'),
                        child: const Icon(Icons.chat_bubble_outline, color: SkColors.plum)),
                  ),
              ]),
            ),
        ]),
      ),
    );
  }
}

class _StateChip extends StatelessWidget {
  const _StateChip({required this.state, required this.label});
  final String state, label;
  @override
  Widget build(BuildContext context) {
    final (fg, bg) = switch (state) {
      'quoted' => (SkColors.ok, SkColors.okBg),
      'pricing' => (const Color(0xFF2456C9), const Color(0xFFE8EFFC)),
      'waiting' => (Colors.black87, const Color(0xFFEDEAF2)),
      _ => (Colors.black45, const Color(0xFFF2F0F5)),
    };
    return Container(
      constraints: const BoxConstraints(maxWidth: 130),
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
      decoration: BoxDecoration(color: bg, borderRadius: BorderRadius.circular(20)),
      child: Text('● $label', overflow: TextOverflow.ellipsis, style: TextStyle(color: fg, fontSize: 12, fontWeight: FontWeight.w600)),
    );
  }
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
            Expanded(
                child: Text(m.title,
                    style: const TextStyle(fontWeight: FontWeight.w700))),
            if (!m.typedByCustomer)
              Text('${(m.confidence * 100).round()}%',
                  style: const TextStyle(color: Colors.black54)),
          ]),
          if (m.howToTake.isNotEmpty)
            Text(m.howToTake, style: const TextStyle(color: Colors.black54)),
          if (!m.typedByCustomer) const SizedBox(height: 6),
          if (!m.typedByCustomer)
            ClipRRect(
              borderRadius: BorderRadius.circular(9),
              child: LinearProgressIndicator(
                value: m.confidence,
                minHeight: 6,
                color: low ? SkColors.warn : SkColors.ok,
                backgroundColor: SkColors.line,
              ),
            ),
          if (low)
            const Padding(
              padding: EdgeInsets.only(top: 4),
              child: Text('Thora dhundla hai, pharmacist khaas tor par dekhega',
                  style: TextStyle(color: SkColors.warn, fontSize: 13)),
            ),
        ]),
      ),
    );
  }
}

class _QuoteCard extends StatelessWidget {
  const _QuoteCard(
      {required this.q,
      required this.requestId,
      required this.cheapest,
      required this.enabled,
      this.fresh = false,
      this.onOpen});
  final Quotation q;
  final String requestId;
  final bool cheapest, enabled;

  /// Not opened yet: flashes in changing colours with a "NAYI" tag.
  final bool fresh;
  final VoidCallback? onOpen;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 4),
      child: AttentionPulse(
        active: fresh && enabled,
        child: _card(context),
      ),
    );
  }

  Widget _card(BuildContext context) {
    return Card(
      margin: EdgeInsets.zero,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(16),
        side: BorderSide(
            color: cheapest ? SkColors.ok : SkColors.line,
            width: cheapest ? 2 : 1),
      ),
      child: InkWell(
        borderRadius: BorderRadius.circular(16),
        onTap: enabled
            ? () {
                onOpen?.call();
                context.push('/quote?rx=$requestId', extra: q);
              }
            : null,
        child: Padding(
          padding: const EdgeInsets.all(14),
          child:
              Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Row(children: [
              if (fresh && enabled)
                Container(
                  margin: const EdgeInsets.only(right: 8),
                  padding:
                      const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
                  decoration: BoxDecoration(
                      color: SkColors.brand,
                      borderRadius: BorderRadius.circular(20)),
                  child: const Text('NAYI',
                      style: TextStyle(
                          color: Colors.white,
                          fontWeight: FontWeight.w900,
                          fontSize: 12)),
                ),
              Expanded(
                  child: Text(q.storeName,
                      style: const TextStyle(
                          fontWeight: FontWeight.w800, fontSize: 16))),
              Text(rupees(q.total),
                  style: const TextStyle(
                      fontWeight: FontWeight.w800, fontSize: 18)),
            ]),
            if (enabled)
              const Padding(
                padding: EdgeInsets.only(top: 2),
                child: Text('Dabayein: bill dekhein aur order lagayein ›',
                    style: TextStyle(
                        color: SkColors.brand, fontWeight: FontWeight.w700)),
              ),
            const SizedBox(height: 4),
            Text(
                [
                  '${(q.distanceM / 1000).toStringAsFixed(1)} km',
                  if (q.etaMinutes != null) '${q.etaMinutes} min',
                  if (q.rating != null)
                    q.rating! > 0
                        ? '★ ${q.rating!.toStringAsFixed(1)}'
                        : 'Nayi pharmacy',
                ].join(' · '),
                style: const TextStyle(color: Colors.black54)),
            const SizedBox(height: 6),
            Wrap(spacing: 6, children: [
              if (cheapest)
                const Chip(
                    label: Text('Sab se sasta'),
                    backgroundColor: SkColors.okBg),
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
        child: Padding(
            padding: const EdgeInsets.all(14),
            child: Text(text, style: TextStyle(color: color))),
      );
}
