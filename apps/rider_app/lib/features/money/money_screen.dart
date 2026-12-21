
import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_core/flutter_core.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:image_picker/image_picker.dart';

import '../../app/config.dart';
import '../../app/providers.dart';
import '../offers/domain/models.dart';

num _n(dynamic v) => v is num ? v : num.tryParse('$v') ?? 0;

String _when(dynamic v) {
  final t = DateTime.tryParse('${v ?? ''}');
  if (t == null) return '';
  final pk = t.toUtc().add(const Duration(hours: 5));
  final h = pk.hour % 12 == 0 ? 12 : pk.hour % 12;
  return '${pk.day}/${pk.month} $h:${pk.minute.toString().padLeft(2, '0')} ${pk.hour < 12 ? 'AM' : 'PM'}';
}

String _methodName(String m) => switch (m) {
      'easypaisa' => 'Easypaisa',
      'jazzcash' => 'JazzCash',
      'bank' => tx('Bank', 'بینک'),
      'raast' => 'Raast',
      'cash_office' => tx('Cash at office', 'دفتر میں نقد'),
      _ => m,
    };

IconData _methodIcon(String m) => switch (m) {
      'easypaisa' || 'jazzcash' => Icons.phone_android,
      'bank' => Icons.account_balance,
      'raast' => Icons.bolt,
      _ => Icons.storefront,
    };

/// What a ledger line means, in words a rider uses.
String _entryName(String t) => switch (t) {
      'balance_topup' => tx('Money added', 'رقم ڈالی'),
      'cod_deposit' => tx('Cash handed in', 'کیش جمع کروایا'),
      'cod_collected' => tx('Cash from customer', 'کسٹمر سے کیش'),
      'paid_store_cash' => tx('Paid to shop in cash', 'دکان کو نقد دیا'),
      'rider_earning' => tx('Your earning', 'آپ کی کمائی'),
      'payout' => tx('Paid to you', 'آپ کو ادائیگی'),
      _ => tx('Adjustment', 'درستی'),
    };

/// "Mera balance": the rider's money in one place.
///   Advance (peshgi): prepaid balance, the minimum needed for orders, add money by receipt.
///   Credit (udhaar): company cash he holds and his limit, hand it in by receipt.
class MoneyScreen extends ConsumerStatefulWidget {
  const MoneyScreen({super.key, this.openForm = false});
  final bool openForm;
  @override
  ConsumerState<MoneyScreen> createState() => _MoneyScreenState();
}

class _MoneyScreenState extends ConsumerState<MoneyScreen> {
  Map<String, dynamic>? _d;
  String? _error;
  void Function(dynamic)? _onMoney;
  dynamic _socket; // kept from initState: ref can't be read in dispose

  Future<void> _load() async {
    if (demoMode) {
      setState(() => _error = tx('Your balance is not shown in demo mode.', 'ڈیمو میں بیلنس نہیں دکھتا۔'));
      return;
    }
    try {
      final r = await ref.read(apiClientProvider).dio.get('/rider/money');
      if (mounted) setState(() { _d = Map<String, dynamic>.from(r.data as Map); _error = null; });
    } catch (e) {
      if (mounted) setState(() => _error = friendlyError(e));
    }
  }

  @override
  void initState() {
    super.initState();
    _load().then((_) {
      if (widget.openForm && mounted && _d != null) _openForm();
    });
    // Office approved / turned down a request, or changed the mode: show it at once.
    final s = _socket = ref.read(socketProvider)?.socket;
    if (s != null) {
      _onMoney = (_) => _load();
      s.on('rider.money', _onMoney!);
      s.on('rider.balance_low', _onMoney!);
    }
  }

  @override
  void dispose() {
    final s = _socket;
    if (s != null && _onMoney != null) {
      s.off('rider.money', _onMoney);
      s.off('rider.balance_low', _onMoney);
    }
    super.dispose();
  }

  Future<void> _openForm() async {
    final d = _d;
    if (d == null) return;
    final sent = await showModalBottomSheet<bool>(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      showDragHandle: true,
      backgroundColor: Colors.white,
      builder: (_) => _SendMoneySheet(
        advance: d['mode'] == 'advance',
        accounts: [for (final a in (d['accounts'] as List? ?? const [])) Map<String, dynamic>.from(a as Map)],
        suggested: _n(d['needToAdd']).toDouble(),
        cashInHand: _n(d['cashInHand']).toDouble(),
      ),
    );
    if (sent == true) {
      await _load();
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(
          content: Text(tx('Sent. The office will check it and your balance will update.', 'بھیج دیا۔ دفتر چیک کرے گا، پھر بیلنس اپ ڈیٹ ہو جائے گا۔')),
          backgroundColor: SkColors.ok,
        ));
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final d = _d;
    return Scaffold(
      appBar: AppBar(title: Text(tx('My balance', 'میرا بیلنس')), actions: const [LangButton(compact: true)]),
      body: RefreshIndicator(
        onRefresh: _load,
        child: ListView(padding: const EdgeInsets.fromLTRB(16, 4, 16, 32), children: [
          if (d == null && _error == null) const Padding(padding: EdgeInsets.all(40), child: Center(child: CircularProgressIndicator())),
          if (_error != null) Padding(padding: const EdgeInsets.all(16), child: Text(_error!, style: const TextStyle(color: SkColors.brand))),
          if (d != null) ...[
            _Hero(d: d, onAdd: _openForm),
            if (d['mode'] == 'advance') const _HowItWorks(),
            _Accounts(accounts: [for (final a in (d['accounts'] as List? ?? const [])) Map<String, dynamic>.from(a as Map)]),
            _Requests(rows: [for (final r in (d['requests'] as List? ?? const [])) Map<String, dynamic>.from(r as Map)]),
            _Entries(rows: [for (final e in (d['entries'] as List? ?? const [])) Map<String, dynamic>.from(e as Map)]),
          ],
        ]),
      ),
    );
  }
}

/// The big card on top: balance, whether orders can come, and the one button.
class _Hero extends StatelessWidget {
  const _Hero({required this.d, required this.onAdd});
  final Map<String, dynamic> d;
  final VoidCallback onAdd;

  @override
  Widget build(BuildContext context) {
    final advance = d['mode'] == 'advance';
    final balance = _n(d['balance']);
    final minB = _n(d['minBalance']);
    final cash = _n(d['cashInHand']);
    final limit = _n(d['codLimit']);
    final can = d['canTakeOrders'] == true;
    final need = _n(d['needToAdd']);
    final pending = _n(d['pendingAmount']);
    final used = advance ? (minB <= 0 ? 1.0 : (balance / (minB * 3)).clamp(0.0, 1.0)) : (limit <= 0 ? 0.0 : (cash / limit).clamp(0.0, 1.0));
    return Container(
      margin: const EdgeInsets.only(top: 6),
      padding: const EdgeInsets.fromLTRB(20, 18, 20, 20),
      decoration: BoxDecoration(
        borderRadius: BorderRadius.circular(24),
        gradient: LinearGradient(
          begin: Alignment.topLeft,
          end: Alignment.bottomRight,
          colors: advance ? const [Color(0xFF241A3A), Color(0xFF4B2C6F)] : const [Color(0xFF3A1F14), Color(0xFFB8401C)],
        ),
        boxShadow: const [BoxShadow(color: Color(0x33241A3A), blurRadius: 18, offset: Offset(0, 8))],
      ),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Row(children: [
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
            decoration: BoxDecoration(color: Colors.white.withValues(alpha: .16), borderRadius: BorderRadius.circular(20)),
            child: Row(mainAxisSize: MainAxisSize.min, children: [
              Icon(advance ? Icons.account_balance_wallet : Icons.handshake_outlined, color: Colors.white, size: 16),
              const SizedBox(width: 6),
              Text(advance ? tx('Advance balance', 'پیشگی بیلنس') : tx('Credit (udhaar)', 'ادھار'),
                  style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w700, fontSize: 13)),
            ]),
          ),
          const Spacer(),
          Icon(can ? Icons.check_circle : Icons.pause_circle_filled, color: can ? const Color(0xFF7CE3B3) : const Color(0xFFFFC56B), size: 20),
          const SizedBox(width: 4),
          Text(can ? tx('Orders on', 'آرڈر آ رہے ہیں') : tx('Orders paused', 'آرڈر رکے ہوئے'),
              style: TextStyle(color: can ? const Color(0xFF7CE3B3) : const Color(0xFFFFC56B), fontWeight: FontWeight.w700, fontSize: 13)),
        ]),
        const SizedBox(height: 16),
        Text(advance ? tx('Your balance', 'آپ کا بیلنس') : tx('Company cash with you', 'آپ کے پاس کمپنی کا کیش'),
            style: const TextStyle(color: Colors.white70, fontSize: 14)),
        const SizedBox(height: 2),
        Text(rupees(advance ? balance : cash),
            style: TextStyle(color: advance && balance < 0 ? const Color(0xFFFFB4A1) : Colors.white, fontSize: 40, fontWeight: FontWeight.w900, letterSpacing: -.5)),
        const SizedBox(height: 12),
        ClipRRect(
          borderRadius: BorderRadius.circular(8),
          child: LinearProgressIndicator(
            value: used.toDouble(),
            minHeight: 8,
            backgroundColor: Colors.white.withValues(alpha: .18),
            color: advance ? (can ? const Color(0xFF7CE3B3) : const Color(0xFFFFC56B)) : (used > .8 ? const Color(0xFFFFB4A1) : const Color(0xFF7CE3B3)),
          ),
        ),
        const SizedBox(height: 8),
        Text(
          advance
              ? (can
                  ? tx('Minimum to get orders: ${rupees(minB)}', 'آرڈر کے لیے کم از کم: ${rupees(minB)}')
                  : tx('Add ${rupees(need)} or more to get orders again (minimum ${rupees(minB)}).', 'آرڈر دوبارہ لینے کے لیے ${rupees(need)} یا زیادہ ڈالیں (کم از کم ${rupees(minB)})۔'))
              : tx('Limit ${rupees(limit)}. At the limit no cash orders come: hand the cash in.', 'حد ${rupees(limit)}۔ حد پوری ہو تو کیش والے آرڈر نہیں آتے: کیش جمع کروائیں۔'),
          style: const TextStyle(color: Colors.white70, fontSize: 13),
        ),
        if (pending > 0) ...[
          const SizedBox(height: 8),
          Row(children: [
            const Icon(Icons.hourglass_top, color: Colors.white70, size: 16),
            const SizedBox(width: 6),
            Expanded(child: Text(tx('${rupees(pending)} waiting for the office to check', '${rupees(pending)} دفتر کے چیک کرنے کے انتظار میں'), style: const TextStyle(color: Colors.white, fontSize: 13))),
          ]),
        ],
        const SizedBox(height: 16),
        SizedBox(
          width: double.infinity,
          child: FilledButton.icon(
            style: FilledButton.styleFrom(backgroundColor: Colors.white, foregroundColor: SkColors.plum),
            onPressed: onAdd,
            icon: Icon(advance ? Icons.add_circle : Icons.upload),
            label: Text(advance ? tx('Add money', 'رقم ڈالیں') : tx('Hand in cash', 'کیش جمع کروائیں')),
          ),
        ),
      ]),
    );
  }
}

class _HowItWorks extends StatelessWidget {
  const _HowItWorks();
  @override
  Widget build(BuildContext context) => Card(
        child: Theme(
          data: Theme.of(context).copyWith(dividerColor: Colors.transparent),
          child: ExpansionTile(
            leading: const Icon(Icons.lightbulb_outline, color: SkColors.warn),
            title: Text(tx('How the advance balance works', 'پیشگی بیلنس کیسے چلتا ہے'), style: const TextStyle(fontWeight: FontWeight.w700)),
            childrenPadding: const EdgeInsets.fromLTRB(16, 0, 16, 14),
            children: [
              for (final (i, line) in [
                tx('Put money in your balance from Easypaisa, JazzCash or the bank, then send the receipt here.', 'ایزی پیسہ، جاز کیش یا بینک سے بیلنس میں رقم ڈالیں، پھر رسید یہاں بھیجیں۔'),
                tx('At the shop, pay the amount the app shows in cash and pick up the pack.', 'دکان پر ایپ میں لکھی رقم نقد دیں اور پیک اٹھائیں۔'),
                tx('Take the whole amount from the customer. That cash is yours.', 'کسٹمر سے پوری رقم لیں۔ یہ کیش آپ کا ہے۔'),
                tx('SAB KUCH\'s commission and delivery share come off your balance by themselves.', 'SAB KUCH کا کمیشن اور ڈیلیوری کا حصہ بیلنس سے خود کٹ جاتا ہے۔'),
              ].indexed)
                Padding(
                  padding: const EdgeInsets.symmetric(vertical: 4),
                  child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    CircleAvatar(radius: 11, backgroundColor: SkColors.plum, child: Text('${i + 1}', style: const TextStyle(color: Colors.white, fontSize: 12))),
                    const SizedBox(width: 10),
                    Expanded(child: Text(line)),
                  ]),
                ),
            ],
          ),
        ),
      );
}

/// The company's own accounts the rider sends money to, with a copy button.
class _Accounts extends StatelessWidget {
  const _Accounts({required this.accounts});
  final List<Map<String, dynamic>> accounts;
  @override
  Widget build(BuildContext context) {
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      _Heading(tx('Send money to', 'رقم یہاں بھیجیں')),
      if (accounts.isEmpty)
        Card(child: Padding(padding: const EdgeInsets.all(14), child: Text(tx('The office has not added its accounts yet. Ask the office where to send.', 'دفتر نے ابھی اکاؤنٹ نہیں لکھے۔ دفتر سے پوچھیں کہاں بھیجنا ہے۔')))),
      for (final a in accounts)
        Card(
          child: ListTile(
            leading: CircleAvatar(backgroundColor: SkColors.okBg, child: Icon(_methodIcon('${a['method']}'), color: SkColors.ok)),
            title: Text('${_methodName('${a['method']}')}${a['bank'] != null && '${a['bank']}'.isNotEmpty ? ' · ${a['bank']}' : ''}', style: const TextStyle(fontWeight: FontWeight.w800)),
            subtitle: Text('${a['number']}\n${a['title']}${a['note'] != null && '${a['note']}'.isNotEmpty ? ' · ${a['note']}' : ''}'),
            isThreeLine: true,
            trailing: IconButton(
              tooltip: tx('Copy number', 'نمبر کاپی کریں'),
              icon: const Icon(Icons.copy),
              onPressed: () {
                Clipboard.setData(ClipboardData(text: '${a['number']}'));
                ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(tx('Number copied', 'نمبر کاپی ہو گیا'))));
              },
            ),
          ),
        ),
    ]);
  }
}

class _Requests extends StatelessWidget {
  const _Requests({required this.rows});
  final List<Map<String, dynamic>> rows;
  @override
  Widget build(BuildContext context) {
    if (rows.isEmpty) return const SizedBox.shrink();
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      _Heading(tx('Money I sent', 'میری بھیجی رقم')),
      for (final r in rows)
        Card(
          child: ListTile(
            leading: CircleAvatar(backgroundColor: SkColors.screen, child: Icon(_methodIcon('${r['method']}'), color: SkColors.plum)),
            title: Text('${rupees(_n(r['amount']))} · ${_methodName('${r['method']}')}', style: const TextStyle(fontWeight: FontWeight.w800)),
            subtitle: Text([
              if (r['reference_no'] != null) 'TID ${r['reference_no']}',
              _when(r['created_at']),
              if (r['status'] == 'rejected' && r['office_note'] != null) tx('Reason: ${r['office_note']}', 'وجہ: ${r['office_note']}'),
            ].join('\n')),
            isThreeLine: true,
            trailing: _StatusPill('${r['status']}'),
          ),
        ),
    ]);
  }
}

class _StatusPill extends StatelessWidget {
  const _StatusPill(this.status);
  final String status;
  @override
  Widget build(BuildContext context) {
    final (label, fg, bg) = switch (status) {
      'verified' => (tx('Added', 'شامل ہو گیا'), SkColors.ok, SkColors.okBg),
      'rejected' => (tx('Turned down', 'رد ہو گیا'), const Color(0xFFB3261E), const Color(0xFFFDE7E4)),
      _ => (tx('Checking', 'چیک ہو رہا ہے'), SkColors.warn, const Color(0xFFFFF4E5)),
    };
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
      decoration: BoxDecoration(color: bg, borderRadius: BorderRadius.circular(20)),
      child: Text(label, style: TextStyle(color: fg, fontWeight: FontWeight.w800, fontSize: 12)),
    );
  }
}

class _Entries extends StatelessWidget {
  const _Entries({required this.rows});
  final List<Map<String, dynamic>> rows;
  @override
  Widget build(BuildContext context) {
    if (rows.isEmpty) return const SizedBox.shrink();
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      _Heading(tx('Latest entries', 'تازہ اندراج')),
      Card(
        child: Column(children: [
          for (final (i, e) in rows.indexed) ...[
            if (i > 0) const Divider(height: 1, indent: 16, endIndent: 16, color: SkColors.line),
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
              child: Row(children: [
                Expanded(
                  child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Text(_entryName('${e['entry_type']}'), style: const TextStyle(fontWeight: FontWeight.w700)),
                    Text('${e['order_number'] != null ? '#${e['order_number']} · ' : ''}${_when(e['created_at'])}', style: const TextStyle(color: Colors.black54, fontSize: 12)),
                  ]),
                ),
                Text('${_n(e['amount']) >= 0 ? '+' : '−'}${rupees(_n(e['amount']).abs())}',
                    style: TextStyle(fontWeight: FontWeight.w900, color: _n(e['amount']) >= 0 ? SkColors.ok : const Color(0xFFB3261E))),
              ]),
            ),
          ],
        ]),
      ),
    ]);
  }
}

class _Heading extends StatelessWidget {
  const _Heading(this.text);
  final String text;
  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.fromLTRB(4, 20, 4, 0),
        child: Text(text, style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w900, color: SkColors.plum)),
      );
}

/// Form: amount, how it was sent, transaction number, receipt photo.
class _SendMoneySheet extends ConsumerStatefulWidget {
  const _SendMoneySheet({required this.advance, required this.accounts, required this.suggested, required this.cashInHand});
  final bool advance;
  final List<Map<String, dynamic>> accounts;
  final double suggested, cashInHand;
  @override
  ConsumerState<_SendMoneySheet> createState() => _SendMoneySheetState();
}

class _SendMoneySheetState extends ConsumerState<_SendMoneySheet> {
  final _amount = TextEditingController();
  final _tid = TextEditingController();
  final _from = TextEditingController();
  String _method = 'easypaisa';
  (String, Uint8List, String)? _photo;
  bool _busy = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    final s = widget.advance ? widget.suggested : widget.cashInHand;
    if (s > 0) _amount.text = s.ceil().toString();
    if (widget.accounts.isNotEmpty) _method = '${widget.accounts.first['method']}';
  }

  @override
  void dispose() {
    _amount.dispose();
    _tid.dispose();
    _from.dispose();
    super.dispose();
  }

  Future<void> _pick(ImageSource src) async {
    final f = await ImagePicker().pickImage(source: src, imageQuality: 80, maxWidth: 1800);
    if (f == null) return;
    final b = await f.readAsBytes();
    setState(() => _photo = (f.name, b, f.mimeType ?? 'image/jpeg'));
  }

  Future<void> _send() async {
    final amount = double.tryParse(_amount.text.replaceAll(',', '').trim()) ?? 0;
    final office = _method == 'cash_office';
    if (amount < 100) return setState(() => _error = tx('Write the amount (Rs 100 or more).', 'رقم لکھیں (100 روپے یا زیادہ)۔'));
    if (!office && _tid.text.trim().length < 4) return setState(() => _error = tx('Write the transaction number (TID) from the payment message.', 'ادائیگی کے پیغام والا ٹرانزیکشن نمبر (TID) لکھیں۔'));
    if (!office && _photo == null) return setState(() => _error = tx('Add a photo or screenshot of the receipt.', 'رسید کی تصویر یا اسکرین شاٹ لگائیں۔'));
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final p = _photo;
      await ref.read(apiClientProvider).dio.post('/rider/money/requests', data: FormData.fromMap({
        'amount': amount.toString(),
        'method': _method,
        if (!office) 'referenceNo': _tid.text.trim(),
        if (_from.text.trim().isNotEmpty) 'sentFrom': _from.text.trim(),
        if (p != null) 'receipt': MultipartFile.fromBytes(p.$2, filename: p.$1, contentType: DioMediaType.parse(p.$3)),
      }));
      if (mounted) Navigator.of(context).pop(true);
    } catch (e) {
      setState(() => _error = friendlyError(e));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final office = _method == 'cash_office';
    final methods = ['easypaisa', 'jazzcash', 'bank', 'raast', 'cash_office'];
    return Padding(
      padding: EdgeInsets.only(bottom: MediaQuery.of(context).viewInsets.bottom),
      child: ListView(shrinkWrap: true, padding: const EdgeInsets.fromLTRB(20, 0, 20, 24), children: [
        Text(widget.advance ? tx('Add money to your balance', 'بیلنس میں رقم ڈالیں') : tx('Hand in company cash', 'کمپنی کا کیش جمع کروائیں'),
            style: const TextStyle(fontSize: 22, fontWeight: FontWeight.w900, color: SkColors.plum)),
        const SizedBox(height: 4),
        Text(tx('First send the money, then fill this in. The office checks its account and adds it.', 'پہلے رقم بھیجیں، پھر یہ بھریں۔ دفتر اپنا اکاؤنٹ چیک کر کے شامل کر دے گا۔'),
            style: const TextStyle(color: Colors.black54)),
        const SizedBox(height: 16),
        TextField(
          controller: _amount,
          keyboardType: TextInputType.number,
          style: const TextStyle(fontSize: 24, fontWeight: FontWeight.w900),
          decoration: InputDecoration(labelText: tx('Amount', 'رقم'), prefixText: 'Rs '),
        ),
        const SizedBox(height: 8),
        Wrap(spacing: 8, children: [
          for (final v in [500, 1000, 2000, 5000])
            ActionChip(label: Text(rupees(v)), onPressed: () => setState(() => _amount.text = '$v')),
        ]),
        const SizedBox(height: 16),
        Text(tx('Sent by', 'کس ذریعے سے بھیجی'), style: const TextStyle(fontWeight: FontWeight.w800)),
        const SizedBox(height: 6),
        Wrap(spacing: 8, runSpacing: 8, children: [
          for (final m in methods)
            ChoiceChip(
              avatar: Icon(_methodIcon(m), size: 18),
              label: Text(_methodName(m)),
              selected: _method == m,
              onSelected: (_) => setState(() => _method = m),
            ),
        ]),
        if (!office) ...[
          const SizedBox(height: 16),
          TextField(controller: _tid, decoration: InputDecoration(labelText: tx('Transaction number (TID)', 'ٹرانزیکشن نمبر (TID)'), prefixIcon: const Icon(Icons.tag))),
          const SizedBox(height: 10),
          TextField(controller: _from, decoration: InputDecoration(labelText: tx('Sent from (your number or account, optional)', 'کس نمبر یا اکاؤنٹ سے (اختیاری)'), prefixIcon: const Icon(Icons.person_outline))),
          const SizedBox(height: 14),
          Text(tx('Receipt photo or screenshot', 'رسید کی تصویر یا اسکرین شاٹ'), style: const TextStyle(fontWeight: FontWeight.w800)),
          const SizedBox(height: 8),
          if (_photo != null)
            Stack(children: [
              ClipRRect(borderRadius: BorderRadius.circular(14), child: Image.memory(_photo!.$2, height: 180, width: double.infinity, fit: BoxFit.cover)),
              Positioned(
                right: 6,
                top: 6,
                child: IconButton.filled(
                  style: IconButton.styleFrom(backgroundColor: Colors.black54),
                  onPressed: () => setState(() => _photo = null),
                  icon: const Icon(Icons.close, color: Colors.white),
                ),
              ),
            ])
          else
            Row(children: [
              Expanded(child: OutlinedButton.icon(onPressed: () => _pick(ImageSource.camera), icon: const Icon(Icons.photo_camera), label: Text(tx('Camera', 'کیمرہ')))),
              const SizedBox(width: 10),
              Expanded(child: OutlinedButton.icon(onPressed: () => _pick(ImageSource.gallery), icon: const Icon(Icons.photo_library), label: Text(tx('Gallery', 'گیلری')))),
            ]),
        ] else
          Padding(
            padding: const EdgeInsets.only(top: 14),
            child: Text(tx('Hand the cash to the office. The office will add it after counting.', 'کیش دفتر میں دیں۔ دفتر گن کر شامل کر دے گا۔'), style: const TextStyle(color: Colors.black54)),
          ),
        if (_error != null) Padding(padding: const EdgeInsets.only(top: 12), child: Text(_error!, style: const TextStyle(color: Color(0xFFB3261E), fontWeight: FontWeight.w700))),
        const SizedBox(height: 18),
        FilledButton(
          onPressed: _busy ? null : _send,
          child: Text(_busy ? tx('Sending…', 'بھیج رہے ہیں…') : tx('Send to the office', 'دفتر کو بھیجیں')),
        ),
      ]),
    );
  }
}
