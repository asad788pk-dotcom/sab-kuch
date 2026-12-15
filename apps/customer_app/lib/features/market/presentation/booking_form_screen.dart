import 'package:flutter/material.dart';
import 'package:flutter_core/flutter_core.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../app/providers.dart';
import '../../addresses/domain/picked_address.dart';
import '../../photos/photo_chat.dart';
import '../data/market.dart';
import '../data/market_providers.dart';
import 'widgets.dart';

/// Book a visit: what work, which day, what time, where. Nearby providers get the job; the first to accept takes it.
class BookingFormScreen extends ConsumerStatefulWidget {
  const BookingFormScreen({super.key, required this.slug, this.categoryId, this.storeId});
  final String slug;
  final int? categoryId;
  final String? storeId;
  @override
  ConsumerState<BookingFormScreen> createState() => _BookingFormScreenState();
}

class _BookingFormScreenState extends ConsumerState<BookingFormScreen> {
  late int? _cat = widget.categoryId;
  late DateTime _day = _today;
  String _slot = 'asap';
  final _desc = TextEditingController();
  bool _busy = false;
  String? _err;
  Business? _store;
  final List<PickedPhoto> _photos = [];
  String? _link;

  static DateTime get _today {
    final n = DateTime.now();
    return DateTime(n.year, n.month, n.day);
  }

  @override
  void initState() {
    super.initState();
    final id = widget.storeId;
    if (id != null) {
      ref.read(marketRepositoryProvider).business(id).then((b) {
        if (mounted) setState(() => _store = b);
      }, onError: (_) {});
    }
  }

  @override
  void dispose() {
    _desc.dispose();
    super.dispose();
  }

  static const _days = ['Pir', 'Mangal', 'Budh', 'Jumeraat', 'Jumma', 'Hafta', 'Itwaar'];
  static const _months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  String _dayLabel(DateTime d) {
    final diff = d.difference(_today).inDays;
    if (diff == 0) return 'Aaj';
    if (diff == 1) return 'Kal';
    return '${_days[d.weekday - 1]}\n${d.day} ${_months[d.month - 1]}';
  }

  String _iso(DateTime d) => '${d.year}-${d.month.toString().padLeft(2, '0')}-${d.day.toString().padLeft(2, '0')}';

  Future<void> _pickAddress() async {
    final p = await context.push<PickedAddress>('/address', extra: ref.read(deliveryAddressProvider));
    if (p != null) ref.read(deliveryAddressProvider.notifier).state = p;
  }

  Future<void> _askLink() async {
    final c = TextEditingController();
    final v = await showDialog<String>(
      context: context,
      builder: (d) => AlertDialog(
        title: const Text('Internet ka link'),
        content: TextField(
          controller: c,
          autofocus: true,
          keyboardType: TextInputType.url,
          decoration: const InputDecoration(hintText: 'https://...', helperText: 'Jis page par cheez dekhi, uska link paste karein'),
        ),
        actions: [
          TextButton(onPressed: () => Navigator.pop(d), child: const Text('Wapas')),
          FilledButton(onPressed: () => Navigator.pop(d, c.text.trim()), child: const Text('Lagaein')),
        ],
      ),
    );
    if (v == null || v.isEmpty || !mounted) return;
    setState(() => _link = v.startsWith('http') ? v : 'https://$v');
  }

  Future<void> _send(BizType t) async {
    final a = ref.read(deliveryAddressProvider);
    final text = _desc.text.trim();
    if (t.categories.isNotEmpty && _cat == null) return setState(() => _err = 'Pehle kaam ki qism chunein.');
    if (text.length < 5) return setState(() => _err = 'Thora sa likhein kya masla hai (kam az kam 5 huroof).');
    if (a == null) return _pickAddress();
    setState(() => (_busy = true, _err = null));
    try {
      final b = await ref.read(marketRepositoryProvider).book(
            typeSlug: t.slug, categoryId: _cat, storeId: widget.storeId, address: a.text, lat: a.point.latitude, lng: a.point.longitude,
            date: _iso(_day), slot: _slot, description: text,
          );
      ref.invalidate(myBookingsProvider);
      // Photos and the link go with the job: the provider who accepts (and those offered it) sees them.
      var photoFailed = false;
      final chat = ref.read(photoChatRepositoryProvider);
      try {
        if (_link != null) await chat.send('booking', b.id, link: _link, text: 'Is cheez ka link');
        for (final p in _photos) {
          await chat.send('booking', b.id, photo: p);
        }
      } catch (_) {
        photoFailed = true;
      }
      if (!mounted) return;
      if (photoFailed) {
        ScaffoldMessenger.of(context).showSnackBar(const SnackBar(
            content: Text('Booking chali gayi, lekin kuch tasveerein nahi gayin. Booking ke page par "Tasveer / baat" se dobara bhejein.')));
      }
      context.pushReplacement('/booking/${b.id}?new=1');
    } catch (e) {
      if (mounted) setState(() => (_busy = false, _err = friendlyError(e)));
    }
  }

  @override
  Widget build(BuildContext context) {
    final types = ref.watch(bizTypesProvider);
    return types.when(
      loading: () => Scaffold(appBar: AppBar(), body: const Center(child: CircularProgressIndicator())),
      error: (e, _) => Scaffold(appBar: AppBar(), body: ErrorNote(e, onRetry: () => ref.invalidate(bizTypesProvider))),
      data: (all) {
        final t = all.where((x) => x.slug == widget.slug && x.kind == BizKind.service).firstOrNull;
        if (t == null || !t.live) {
          return Scaffold(appBar: AppBar(), body: const EmptyNote('Yeh service abhi shuru nahi hui.', icon: Icons.schedule));
        }
        return _form(t);
      },
    );
  }

  Widget _form(BizType t) {
    final a = ref.watch(deliveryAddressProvider);
    final cat = t.categories.where((c) => c.id == _cat).firstOrNull;
    final fee = cat?.visitFee ?? _store?.visitFee ?? t.visitFee;
    final who = t.providerLabel ?? 'Mistri';
    final days = [for (var i = 0; i < 14; i++) _today.add(Duration(days: i))];
    return Scaffold(
      appBar: AppBar(title: Text(_store == null ? '$who bulaein' : _store!.name)),
      body: ListView(padding: const EdgeInsets.fromLTRB(16, 8, 16, 24), children: [
        if (t.categories.isNotEmpty) ...[
          const _Label('Kya kaam hai?'),
          Wrap(spacing: 8, runSpacing: 8, children: [
            for (final c in t.categories)
              ChoiceChip(
                avatar: Icon(bizIcon(c.icon ?? t.icon), size: 16, color: t.tint),
                label: Text(c.name),
                selected: _cat == c.id,
                onSelected: (_) => setState(() => _cat = c.id),
              ),
          ]),
        ],
        const _Label('Masla likhein'),
        TextField(
          controller: _desc,
          minLines: 2,
          maxLines: 4,
          maxLength: 500,
          decoration: const InputDecoration(hintText: 'Misaal: kitchen ka nalka tapak raha hai'),
        ),
        const _Label('Tasveer (agar ho)'),
        Text('Masle ki tasveer lagaein, ya internet par dekhi cheez ka link. $who dekh kar sahi saaman le kar aayega.',
            style: const TextStyle(color: Colors.black54, fontSize: 13)),
        const SizedBox(height: 8),
        Wrap(spacing: 8, runSpacing: 8, crossAxisAlignment: WrapCrossAlignment.center, children: [
          for (final p in _photos)
            Stack(children: [
              ClipRRect(borderRadius: BorderRadius.circular(10), child: Image.memory(p.bytes, width: 72, height: 72, fit: BoxFit.cover)),
              Positioned(
                right: 0,
                top: 0,
                child: InkWell(
                  onTap: () => setState(() => _photos.remove(p)),
                  child: const CircleAvatar(radius: 11, backgroundColor: Colors.black54, child: Icon(Icons.close, size: 14, color: Colors.white)),
                ),
              ),
            ]),
          if (_photos.length < 4)
            OutlinedButton.icon(
              icon: const Icon(Icons.add_a_photo_outlined),
              label: Text(_photos.isEmpty ? 'Tasveer lagaein' : 'Aur tasveer'),
              onPressed: () async {
                final p = await pickPhotos(context, max: 4 - _photos.length);
                if (p.isNotEmpty && mounted) setState(() => _photos.addAll(p));
              },
            ),
          if (_link == null)
            TextButton.icon(icon: const Icon(Icons.link), label: const Text('Link lagaein'), onPressed: _askLink)
          else
            InputChip(
              avatar: const Icon(Icons.link, size: 18),
              label: ConstrainedBox(constraints: const BoxConstraints(maxWidth: 200), child: Text(_link!, overflow: TextOverflow.ellipsis)),
              onDeleted: () => setState(() => _link = null),
            ),
        ]),
        const _Label('Kis din?'),
        SizedBox(
          height: 64,
          child: ListView(scrollDirection: Axis.horizontal, children: [
            for (final d in days)
              Padding(
                padding: const EdgeInsets.only(right: 8),
                child: ChoiceChip(
                  label: Text(_dayLabel(d), textAlign: TextAlign.center),
                  selected: d == _day,
                  onSelected: (_) => setState(() => _day = d),
                ),
              ),
          ]),
        ),
        const _Label('Kis waqt?'),
        Wrap(spacing: 8, runSpacing: 8, children: [
          for (final e in slotLabels.entries)
            ChoiceChip(label: Text(e.value), selected: _slot == e.key, onSelected: (_) => setState(() => _slot = e.key)),
        ]),
        const _Label('Kahan?'),
        Card(
          margin: EdgeInsets.zero,
          child: ListTile(
            leading: const Icon(Icons.place_outlined),
            title: Text(a?.text ?? 'Pata chunein', maxLines: 2, overflow: TextOverflow.ellipsis),
            trailing: TextButton(onPressed: _pickAddress, child: Text(a == null ? 'Chunein' : 'Badlein')),
          ),
        ),
        const SizedBox(height: 14),
        Container(
          padding: const EdgeInsets.all(12),
          decoration: BoxDecoration(color: t.tint.withValues(alpha: .08), borderRadius: BorderRadius.circular(12)),
          child: Text(
            [
              if (fee > 0) 'Visit fee ${rs(fee)}.',
              'Kaam ki qeemat $who aa kar batayega, aap ki manzoori ke baad kaam hoga.',
              'Payment kaam mukammal hone par cash mein.',
            ].join(' '),
          ),
        ),
        if (_err != null) ...[
          const SizedBox(height: 10),
          Text(_err!, style: const TextStyle(color: Colors.red)),
        ],
      ]),
      bottomNavigationBar: SafeArea(
        minimum: const EdgeInsets.fromLTRB(16, 0, 16, 12),
        child: FilledButton(
          style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(52), backgroundColor: t.tint),
          onPressed: _busy ? null : () => _send(t),
          child: _busy
              ? const SizedBox(width: 22, height: 22, child: CircularProgressIndicator(strokeWidth: 2.5, color: Colors.white))
              : const Text('Booking bhejein'),
        ),
      ),
    );
  }
}

class _Label extends StatelessWidget {
  const _Label(this.text);
  final String text;
  @override
  Widget build(BuildContext context) =>
      Padding(padding: const EdgeInsets.fromLTRB(0, 14, 0, 8), child: Text(text, style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 15)));
}
