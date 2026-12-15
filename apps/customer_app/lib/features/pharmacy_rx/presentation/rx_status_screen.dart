import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_core/flutter_core.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../app/providers.dart';
import '../../alerts/answer_bell.dart';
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

  /// Bills on this screen are quiet once the customer has seen them (they ring once on arrival);
  /// leaving the screen without answering makes them ring again, as on the bill screen.
  late final AnswerBell _bell = ref.read(answerBellProvider.notifier);
  final _quiet = <String>{};

  @override
  void initState() {
    super.initState();
    _load();
    _timer = Timer.periodic(const Duration(seconds: 2), (_) => _load());
  }

  @override
  void dispose() {
    _timer?.cancel();
    final keys = {..._quiet};
    Future.microtask(() {
      for (final k in keys) {
        _bell.unview(k);
      }
    });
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
      for (final q in rx.quotations) {
        if (_seen.contains(q.id) && _quiet.add('q:${q.id}')) _bell.view('q:${q.id}');
      }
      setState(() {
        _rx = rx;
        _error = null;
        for (final q in arrived) {
          _seen.add(q.id);
          if (rx.status == RxStatus.quoted) _fresh.add(q.id);
        }
      });
      if (rx.status.isFinal) _timer?.cancel();
      // A price that arrives: the bell (answer_bell.dart) rings on every screen with the banner until the
      // customer orders or says no; here the new bill also flashes with "NAYI".
      if (!_firstLoad && arrived.isNotEmpty && rx.status == RxStatus.quoted) ref.read(answerBellProvider.notifier).refresh();
      _firstLoad = false;
    } catch (e) {
      if (mounted) setState(() => _error = friendlyError(e));
    }
  }

  @override
  Widget build(BuildContext context) {
    final rx = _rx;
    return Scaffold(
      appBar: AppBar(
        title: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text('${switch (rx?.kind) {
            RxKind.medicineList => tx('Medicine list', 'دوائی کی فہرست'),
            RxKind.medicinePhoto => tx('Medicine photo', 'دوائی کی تصویر'),
            _ => tx('Prescription', 'نسخہ'),
          }} #${widget.requestId.substring(0, 6).toUpperCase()}'),
          if (rx != null)
            Text(
                [
                  switch (rx.status) {
                    RxStatus.quoted => tx('Prices have arrived', 'قیمتیں آ گئی ہیں'),
                    RxStatus.accepted => tx('Order placed', 'آرڈر بن گیا'),
                    RxStatus.expired => tx('Time is up', 'وقت ختم'),
                    RxStatus.cancelled => tx('Closed', 'بند'),
                    _ => tx('Sent to pharmacies', 'فارمیسیوں کو بھیج دیا گیا'),
                  },
                  if (rx.supplyDays != null) SupplyChoice.describe(rx.supplyDays),
                ].join(' · '),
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
                          lateText: tx('Just a little longer', 'بس تھوڑی دیر')),
                    if (rx.pharmacies.isNotEmpty && !rx.status.isFinal)
                      _Pharmacies(list: rx.pharmacies, requestId: rx.id),
                    _Timeline(
                        status: rx.status,
                        kind: rx.kind,
                        quotes: rx.quotations.length,
                        aiFailed: rx.aiError != null && rx.extraction == null,
                        aiReading: rx.aiReading),
                    if (!rx.status.isFinal && rx.quotations.isEmpty)
                      _Banner(
                          color: SkColors.warn,
                          text:
                              tx('If no pharmacy answers in time, we send it to more nearby pharmacies ourselves.', 'کوئی فارمیسی وقت پر جواب نہ دے تو ہم خود اور قریب کی فارمیسیوں کو بھیج دیتے ہیں۔')),
                    if (rx.notAPrescription && rx.status != RxStatus.expired)
                      _Banner(
                        color: SkColors.warn,
                        text:
                            tx('The AI does not think this photo is a prescription. A pharmacist will still look at it; it is better to add a clear photo again.', 'AI کو یہ تصویر نسخہ نہیں لگی۔ فارماسسٹ پھر بھی دیکھے گا؛ بہتر ہے صاف تصویر دوبارہ لگائیں۔'),
                      )
                    else if (!rx.status.isFinal &&
                        rx.quotations.isEmpty &&
                        (rx.status == RxStatus.ocrFailed ||
                            (rx.aiError != null && rx.extraction == null)))
                      _Banner(
                        color: SkColors.warn,
                        text:
                            tx('The AI could not read the photo clearly. A pharmacist will look at the photo and send a price, or add a new clear photo.', 'AI تصویر صاف نہیں پڑھ سکا۔ فارماسسٹ خود تصویر دیکھ کر قیمت بھیجے گا، یا نئی صاف تصویر لگائیں۔'),
                      ),
                    if (rx.status == RxStatus.expired &&
                        rx.sentToPharmacies == 0)
                      _Banner(
                          color: Colors.black54,
                          text:
                              tx('No open pharmacy was found near your address (5 km) right now. Check the address or send again a little later.', 'آپ کے پتے کے قریب (5 km) ابھی کوئی کھلی فارمیسی نہیں ملی۔ پتہ چیک کریں یا تھوڑی دیر بعد دوبارہ بھیجیں۔'))
                    else if (rx.status == RxStatus.expired)
                      _Banner(
                          color: Colors.black54,
                          text:
                              tx('Time is up and no pharmacy answered. Send again.', 'وقت ختم ہو گیا، کسی فارمیسی نے جواب نہیں دیا۔ دوبارہ بھیجیں۔')),
                    if (rx.quotations.isNotEmpty) ...[
                      const SizedBox(height: 16),
                      Text(tx('Pharmacy prices (${rx.quotations.length})', 'فارمیسیوں کی قیمتیں (${rx.quotations.length})'),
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
                              ? tx('Your list', 'آپ کی فہرست')
                              : tx('The AI read these medicines', 'AI نے یہ دوائیاں پڑھیں'),
                          style: Theme.of(context)
                              .textTheme
                              .titleMedium!
                              .copyWith(fontWeight: FontWeight.w800)),
                      if (rx.extraction!.doctorName != null)
                        Text(rx.extraction!.doctorName!,
                            style: const TextStyle(color: Colors.black54)),
                      for (final m in rx.extraction!.medicines)
                        _MedicineTile(m: m),
                      Padding(
                        padding: EdgeInsets.only(top: 8),
                        child: Text(
                            tx('A pharmacist will check and verify every medicine personally.', 'فارماسسٹ ہر دوائی خود چیک کر کے تصدیق کرے گا۔'),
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
    final what = kind == RxKind.medicinePhoto
        ? tx('the medicine name', 'دوائی کا نام')
        : tx('the prescription', 'نسخہ');
    final labels = [
      kind == RxKind.medicineList ? tx('List received', 'فہرست مل گئی') : tx('Photo received', 'تصویر مل گئی'),
      kind == RxKind.medicineList
          ? tx('You typed it, no AI needed', 'آپ نے خود لکھا، AI کی ضرورت نہیں')
          : stage <= 1 || aiReading
              ? tx('AI is reading $what', 'AI $what پڑھ رہا ہے')
              : (aiFailed
                  ? tx('AI could not read it, a pharmacist will read it', 'AI پڑھ نہیں سکا، فارماسسٹ خود پڑھے گا')
                  : tx('AI has read $what', 'AI نے $what پڑھ لیا')),
      tx('Sent to nearby pharmacies', 'قریب کی فارمیسیوں کو بھیجا'),
      tx('Prices arrived', 'قیمتیں آ گئیں'),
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
                            ? tx('$quotes pharmacies sent a price', '$quotes فارمیسیوں نے قیمت بھیجی')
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
          Text(looking > 0 ? tx('$looking nearby pharmacies are looking', '$looking قریب کی فارمیسیاں دیکھ رہی ہیں') : tx('Sent to ${list.length} nearby pharmacies', '${list.length} قریب کی فارمیسیوں کو بھیجا'),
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
                    Text('${(p.distanceM / 1000).toStringAsFixed(1)} km · ${tx('Verified', 'تصدیق شدہ')}',
                        style: const TextStyle(color: Colors.black54, fontSize: 12)),
                  ]),
                ),
                _StateChip(state: p.state, label: p.stateLabel),
                if (p.canChat)
                  IconButton(
                    tooltip: tx('Talk to ${p.name}', '${p.name} سے بات کریں'),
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
            Padding(
              padding: EdgeInsets.only(top: 4),
              child: Text(tx('A little blurry, a pharmacist will check it closely', 'تھوڑا دھندلا ہے، فارماسسٹ خاص طور پر دیکھے گا'),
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
              Padding(
                padding: EdgeInsets.only(top: 2),
                child: Text(tx('Tap: view the bill and place the order ›', 'دبائیں: بل دیکھیں اور آرڈر لگائیں ›'),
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
                        : tx('New pharmacy', 'نئی فارمیسی'),
                ].join(' · '),
                style: const TextStyle(color: Colors.black54)),
            const SizedBox(height: 6),
            Wrap(spacing: 6, children: [
              if (cheapest)
                Chip(
                    label: Text(tx('Cheapest', 'سب سے سستا')),
                    backgroundColor: SkColors.okBg),
              if (q.hasSubstitute) Chip(label: Text(tx('Substitute medicine', 'متبادل دوائی'))),
              if (q.missing > 0) Chip(label: Text(tx('${q.missing} medicines missing', '${q.missing} دوائیاں نہیں'))),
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
