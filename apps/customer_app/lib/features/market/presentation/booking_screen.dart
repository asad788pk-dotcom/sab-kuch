import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_core/flutter_core.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../photos/photo_chat.dart';
import '../data/market.dart';
import '../data/market_providers.dart';
import 'widgets.dart';

/// One service booking: where it stands, who is coming, the completion code, cancel.
class BookingScreen extends ConsumerStatefulWidget {
  const BookingScreen({super.key, required this.id, this.justBooked = false});
  final String id;
  final bool justBooked;
  @override
  ConsumerState<BookingScreen> createState() => _BookingScreenState();
}

class _BookingScreenState extends ConsumerState<BookingScreen> {
  Booking? _b;
  Object? _error;
  Timer? _poll;
  bool _busy = false;

  @override
  void initState() {
    super.initState();
    _load();
    _poll = Timer.periodic(const Duration(seconds: 8), (_) {
      if (_b?.status.isOpen ?? true) _load();
    });
  }

  @override
  void dispose() {
    _poll?.cancel();
    super.dispose();
  }

  Future<void> _load() async {
    try {
      final b = await ref.read(marketRepositoryProvider).booking(widget.id);
      if (mounted) setState(() => (_b = b, _error = null));
    } catch (e) {
      if (mounted) setState(() => _error = e);
    }
  }

  Future<void> _cancel() async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (c) => AlertDialog(
        title: const Text('Booking cancel karein?'),
        content: const Text('Mistri ko bata diya jaye ga ke ab aana nahi.'),
        actions: [
          TextButton(onPressed: () => Navigator.pop(c, false), child: const Text('Nahi')),
          FilledButton(onPressed: () => Navigator.pop(c, true), child: const Text('Haan, cancel')),
        ],
      ),
    );
    if (ok != true) return;
    setState(() => _busy = true);
    try {
      await ref.read(marketRepositoryProvider).cancelBooking(widget.id, reason: 'Customer ne cancel kiya');
      ref.invalidate(myBookingsProvider);
      await _load();
    } catch (e) {
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(friendlyError(e))));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  static const _steps = [BookingStatus.requested, BookingStatus.accepted, BookingStatus.onTheWay, BookingStatus.started, BookingStatus.completed];

  @override
  Widget build(BuildContext context) {
    final b = _b;
    if (b == null) {
      return Scaffold(
        appBar: AppBar(title: const Text('Booking')),
        body: _error == null ? const Center(child: CircularProgressIndicator()) : ErrorNote(_error!, onRetry: _load),
      );
    }
    final c = hexColor(b.color);
    final at = _steps.indexOf(b.status);
    return Scaffold(
      appBar: AppBar(title: Text('#${b.number}')),
      body: RefreshIndicator(
        onRefresh: _load,
        child: ListView(padding: const EdgeInsets.fromLTRB(16, 8, 16, 24), children: [
          if (widget.justBooked && b.status == BookingStatus.requested)
            Container(
              margin: const EdgeInsets.only(bottom: 12),
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(color: SkColors.okBg, borderRadius: BorderRadius.circular(12)),
              child: const Text('Booking chali gayi. Qareeb ke mistri ko bheji ja rahi hai; jo pehle qubool kare ga woh aaye ga.',
                  style: TextStyle(color: SkColors.ok, fontWeight: FontWeight.w600)),
            ),
          Row(children: [
            TintIcon(icon: bizIcon(b.icon), color: c, size: 52),
            const SizedBox(width: 12),
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text(b.title, style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w900)),
                Text('${b.date} · ${slotLabels[b.slot] ?? b.slot}', style: const TextStyle(color: Colors.black54)),
              ]),
            ),
          ]),
          const SizedBox(height: 16),
          Text(b.status.label, style: TextStyle(fontSize: 17, fontWeight: FontWeight.w800, color: b.status.isOpen ? c : Colors.black54)),
          if (b.cancelReason != null && b.status == BookingStatus.cancelled) Text(b.cancelReason!, style: const TextStyle(color: Colors.black54)),
          if (at >= 0) ...[
            const SizedBox(height: 10),
            Row(children: [
              for (var i = 0; i < _steps.length; i++)
                Expanded(
                  child: Container(
                    height: 6,
                    margin: const EdgeInsets.symmetric(horizontal: 2),
                    decoration: BoxDecoration(color: i <= at ? c : SkColors.line, borderRadius: BorderRadius.circular(3)),
                  ),
                ),
            ]),
          ],
          const SizedBox(height: 16),
          if (b.providerName != null)
            Card(
              margin: const EdgeInsets.only(bottom: 10),
              child: ListTile(
                leading: const Icon(Icons.engineering_outlined),
                title: Text(b.providerName!, style: const TextStyle(fontWeight: FontWeight.w700)),
                subtitle: Text([if (b.providerPhone != null) b.providerPhone!, if (b.providerNote != null) b.providerNote!].join('\n')),
                trailing: b.providerPhone == null
                    ? null
                    : IconButton(
                        tooltip: 'Number copy karein',
                        icon: const Icon(Icons.copy),
                        onPressed: () {
                          Clipboard.setData(ClipboardData(text: b.providerPhone!));
                          ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('Number copy ho gaya')));
                        },
                      ),
              ),
            ),
          if (b.code != null && b.status.isOpen)
            Card(
              margin: const EdgeInsets.only(bottom: 10),
              color: c.withValues(alpha: .08),
              child: Padding(
                padding: const EdgeInsets.all(14),
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  const Text('Kaam mukammal hone ka code'),
                  Text(b.code!, style: TextStyle(fontSize: 30, fontWeight: FontWeight.w900, letterSpacing: 6, color: c)),
                  const Text('Kaam theek ho jaye to hi yeh code mistri ko batayein.', style: TextStyle(color: Colors.black54, fontSize: 12.5)),
                ]),
              ),
            ),
          _row('Visit fee', b.visitFee > 0 ? rs(b.visitFee) : 'Koi nahi'),
          if (b.estimate != null) _row('Mistri ka andaza', rs(b.estimate!)),
          if (b.finalAmount != null) _row('Kul raqam (cash)', rs(b.finalAmount!), bold: true),
          if (b.description != null) _row('Masla', b.description!),
          if (b.address != null) _row('Pata', b.address!),
          const SizedBox(height: 16),
          Wrap(spacing: 10, runSpacing: 10, children: [
            PhotoChatButton(topic: 'booking', id: b.id, label: 'Tasveer / baat', filled: b.status.isOpen),
            PrintBillButton(kind: 'booking', id: b.id),
          ]),
          const SizedBox(height: 12),
          if (b.status.canCancel)
            OutlinedButton(
              onPressed: _busy ? null : _cancel,
              style: OutlinedButton.styleFrom(minimumSize: const Size.fromHeight(48)),
              child: const Text('Booking cancel karein'),
            ),
        ]),
      ),
    );
  }

  Widget _row(String k, String v, {bool bold = false}) => Padding(
        padding: const EdgeInsets.symmetric(vertical: 5),
        child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          SizedBox(width: 120, child: Text(k, style: const TextStyle(color: Colors.black54))),
          Expanded(child: Text(v, style: TextStyle(fontWeight: bold ? FontWeight.w800 : FontWeight.w500))),
        ]),
      );
}
