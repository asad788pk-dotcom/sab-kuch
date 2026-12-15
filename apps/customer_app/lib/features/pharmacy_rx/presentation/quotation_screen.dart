import 'package:flutter/material.dart';
import 'package:flutter_core/flutter_core.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../app/providers.dart';
import '../../alerts/answer_bell.dart';
import '../../market/data/market_providers.dart';
import '../domain/models.dart';

/// One pharmacy's verified price list. Customer picks payment and accepts,
/// which turns the quotation into an order.
class QuotationScreen extends ConsumerStatefulWidget {
  const QuotationScreen({super.key, required this.quote, this.requestId});
  final Quotation quote;
  /// The prescription, for "Pharmacy se baat karein".
  final String? requestId;
  @override
  ConsumerState<QuotationScreen> createState() => _QuotationScreenState();
}

class _QuotationScreenState extends ConsumerState<QuotationScreen> {
  final PaymentMethod _pay = PaymentMethod.cod;
  /// The customer's own quantities (index -> quantity, 0 = removed). Prices stay the pharmacy's.
  late final List<int> _qty = [for (final i in widget.quote.items) i.isAvailable ? i.quantity : 0];

  double get _subtotal {
    var t = 0.0;
    for (var k = 0; k < widget.quote.items.length; k++) {
      final i = widget.quote.items[k];
      if (i.isAvailable) t += _qty[k] * i.unitPrice;
    }
    return t;
  }

  bool get _changed {
    for (var k = 0; k < widget.quote.items.length; k++) {
      final i = widget.quote.items[k];
      if (i.isAvailable && _qty[k] != i.quantity) return true;
    }
    return false;
  }
  bool _busy = false;
  String? _error;

  /// The bell is quiet while this bill is open; it rings again if the customer leaves without answering.
  late final AnswerBell _bell = ref.read(answerBellProvider.notifier);
  String get _screenKey => 'q:${widget.quote.id}';

  @override
  void initState() {
    super.initState();
    // After this frame: a provider must not change while the screen is being built.
    Future.microtask(() => _bell.view(_screenKey));
  }

  @override
  void dispose() {
    final k = _screenKey;
    Future.microtask(() => _bell.unview(k));
    super.dispose();
  }

  /// "Rad karein": no to this pharmacy's bill. The bell stops; other pharmacies' bills can still come.
  Future<void> _reject() async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (c) => AlertDialog(
        title: const Text('Yeh bill rad karein?'),
        content: const Text('Is pharmacy ka bill band ho jayega. Doosri pharmacies ke bill phir bhi aa sakte hain.'),
        actions: [
          TextButton(onPressed: () => Navigator.pop(c, false), child: const Text('Wapas')),
          FilledButton(
              style: FilledButton.styleFrom(backgroundColor: Theme.of(c).colorScheme.error),
              onPressed: () => Navigator.pop(c, true),
              child: const Text('Haan, rad karein')),
        ],
      ),
    );
    if (ok != true || !mounted) return;
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await ref.read(rxRepositoryProvider).reject(widget.quote.id);
      _bell.refresh();
      if (mounted) context.pop();
    } catch (e) {
      if (mounted) setState(() => _error = friendlyError(e));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _accept() async {
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final items = widget.quote.items;
      final changes = <String, int>{
        for (var k = 0; k < items.length; k++)
          if (items[k].id != null && items[k].isAvailable && _qty[k] != items[k].quantity) items[k].id!: _qty[k],
      };
      final orderId = await ref.read(rxRepositoryProvider).accept(widget.quote.id, _pay, quantities: changes);
      _bell.refresh(); // the other pharmacies' bills close with this order: the bell stops
      if (mounted) context.go('/order/$orderId?new=1');
    } catch (e) {
      setState(() => _error = friendlyError(e));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  /// "Cart mein rakhein": keep this bill in "Meri cart" to order it together with other shops' saman (one payment).
  /// The pharmacist's checked bill and the customer's own quantities stay exactly as here.
  Future<void> _keepInCart() async {
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final items = widget.quote.items;
      await ref.read(marketRepositoryProvider).keepBill(widget.quote.id, quantities: {
        for (var k = 0; k < items.length; k++)
          if (items[k].id != null && items[k].isAvailable && _qty[k] != items[k].quantity) items[k].id!: _qty[k],
      });
      _bell.refresh(); // a bill kept in the cart stops ringing
      if (mounted) context.pushReplacement('/cart');
    } catch (e) {
      if (mounted) setState(() => _error = friendlyError(e));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final q = widget.quote;
    final t = Theme.of(context).textTheme;
    final total = _subtotal + q.deliveryFee;
    final empty = _subtotal <= 0;
    return Scaffold(
      appBar: AppBar(
        title: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text(q.storeName),
          Text(
              [
                '${(q.distanceM / 1000).toStringAsFixed(1)} km',
                if (q.validUntil != null)
                  'Qeemat ${q.validUntil!.hour.toString().padLeft(2, '0')}:${q.validUntil!.minute.toString().padLeft(2, '0')} tak pakki',
              ].join(' · '),
              style: const TextStyle(fontSize: 13, color: Colors.black54, fontWeight: FontWeight.w400)),
        ]),
      ),
      body: ListView(padding: const EdgeInsets.fromLTRB(16, 0, 16, 24), children: [
        Card(
          color: SkColors.okBg,
          child: Padding(
            padding: const EdgeInsets.all(14),
            child: Text(
                q.supplyDays == null
                    ? 'Pharmacist ne aap ka nuskha check kar ke yeh list tasdeeq ki hai.'
                    : 'Pharmacist ne aap ka nuskha check kar ke ${SupplyChoice.describe(q.supplyDays)} ka hisaab lagaya hai.',
                style: const TextStyle(color: SkColors.ok, fontWeight: FontWeight.w600)),
          ),
        ),
        const Padding(
          padding: EdgeInsets.fromLTRB(4, 8, 4, 4),
          child: Text('Jitni dawai chahiye utni rakhein: kam karein, barhayein ya hata dein. Bill khud badal jayega. '
              'Tadaad badli to pharmacy ko "order update" ka paigham jayega aur pharmacist nayi tadaad check kar ke pack karega.',
              style: TextStyle(color: Colors.black54)),
        ),
        for (var k = 0; k < q.items.length; k++) _BillLine(
          item: q.items[k],
          qty: _qty[k],
          onChanged: (v) => setState(() => _qty[k] = v),
        ),
        if (widget.requestId != null && q.storeId != null)
          OutlinedButton.icon(
            onPressed: () => context.push('/rx/${widget.requestId}/chat/${q.storeId}', extra: q.storeName),
            icon: const Icon(Icons.chat_bubble_outline),
            label: const Text('Pharmacy se baat karein (likh kar ya awaaz)'),
          ),
        if (q.note != null)
          Card(child: Padding(padding: const EdgeInsets.all(14), child: Text('Pharmacist: ${q.note}'))),
        Card(
          child: Padding(
            padding: const EdgeInsets.all(14),
            child: Column(children: [
              _row('Dawaiyan', rupees(_subtotal)),
              _row('Delivery (${(q.distanceM / 1000).toStringAsFixed(1)} km)', rupees(q.deliveryFee)),
              const Divider(),
              _row('Kul', rupees(total), bold: true),
              if (_changed)
                const Align(
                    alignment: Alignment.centerLeft,
                    child: Text('Aap ne tadaad badli hai: naya bill "order update" ke nishan ke saath pharmacy ko jayega. '
                        'Pharmacist nayi tadaad check kar ke qubool karega (koi dawai itni na ho to naya bill aap ki manzoori ke liye aayega).',
                        style: TextStyle(color: SkColors.ok))),
            ]),
          ),
        ),
        const SizedBox(height: 16),
        Text('Payment', style: t.titleMedium!.copyWith(fontWeight: FontWeight.w800)),
        // Cash on delivery only for now (JazzCash / Easypaisa come once their merchant accounts are ready).
        Card(
          child: ListTile(
            leading: const Icon(Icons.payments_outlined, color: SkColors.ok),
            title: Text(_pay.label, style: const TextStyle(fontWeight: FontWeight.w700)),
            subtitle: const Text('Dawai milne par rider ko cash dein. JazzCash / Easypaisa jald aa rahe hain.'),
            trailing: const Icon(Icons.check_circle, color: SkColors.ok),
          ),
        ),
        if (_error != null) Text(_error!, style: TextStyle(color: Theme.of(context).colorScheme.error)),
        const SizedBox(height: 8),
        FilledButton(
          onPressed: _busy || empty ? null : _accept,
          child: Text(_busy ? 'Order lag raha hai…' : empty ? 'Kam az kam aik dawai rakhein' : 'Order lagayein · ${rupees(total)}'),
        ),
        const SizedBox(height: 6),
        OutlinedButton.icon(
          onPressed: _busy ? null : _reject,
          style: OutlinedButton.styleFrom(foregroundColor: Theme.of(context).colorScheme.error),
          icon: const Icon(Icons.close),
          label: const Text('Yeh bill rad karein'),
        ),
        // Medicine together with grocery, cosmetics or food from other shops: one cart, one payment, separate bills.
        TextButton.icon(
          onPressed: _busy || empty ? null : _keepInCart,
          icon: const Icon(Icons.add_shopping_cart),
          label: const Text('Cart mein rakhein (doosri dukanon ke saman ke saath mangwayein)'),
        ),
      ]),
    );
  }

  Widget _row(String a, String b, {bool bold = false}) => Padding(
        padding: const EdgeInsets.symmetric(vertical: 3),
        child: Row(children: [
          Expanded(child: Text(a, style: TextStyle(fontWeight: bold ? FontWeight.w800 : null))),
          Text(b, style: TextStyle(fontWeight: bold ? FontWeight.w800 : FontWeight.w600)),
        ]),
      );
}

/// One medicine on the bill with - / + (down to 0 = removed, with a way back).
class _BillLine extends StatelessWidget {
  const _BillLine({required this.item, required this.qty, required this.onChanged});
  final QuotationItem item;
  final int qty;
  final ValueChanged<int> onChanged;

  @override
  Widget build(BuildContext context) {
    final i = item;
    final removed = i.isAvailable && qty == 0;
    return Card(
      color: removed ? const Color(0xFFF2F0F5) : null,
      child: Padding(
        padding: const EdgeInsets.fromLTRB(14, 10, 8, 10),
        child: Row(children: [
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(i.name, style: TextStyle(fontWeight: FontWeight.w700, decoration: removed ? TextDecoration.lineThrough : null)),
              Text([
                '${rupees(i.unitPrice)} fi ${i.unitLabel}',
                if (i.isSubstitute) 'Mutabadil (wahi dawai, doosri company)',
                if (!i.isAvailable) 'Is waqt maujood nahi',
                if (i.note != null) i.note!,
              ].join('\n'), style: const TextStyle(color: Colors.black54)),
              if (i.isAvailable && !removed) Text(rupees(qty * i.unitPrice), style: const TextStyle(fontWeight: FontWeight.w800)),
            ]),
          ),
          if (i.isAvailable)
            removed
                ? TextButton(onPressed: () => onChanged(i.quantity), child: const Text('Wapas daalein'))
                : Container(
                    // Figma "Qty Stepper": one bordered box, - | n | +
                    decoration: BoxDecoration(border: Border.all(color: SkColors.line), borderRadius: BorderRadius.circular(10)),
                    child: Row(mainAxisSize: MainAxisSize.min, children: [
                      IconButton(
                        tooltip: qty == 1 ? 'Hata dein' : 'Kam karein',
                        visualDensity: VisualDensity.compact,
                        onPressed: () => onChanged(qty - 1),
                        icon: Icon(qty == 1 ? Icons.delete_outline : Icons.remove, size: 20),
                      ),
                      Container(
                        width: 36,
                        height: 36,
                        alignment: Alignment.center,
                        color: const Color(0xFFF2F0F5),
                        child: Semantics(
                            label: '${i.name} tadaad', child: Text('$qty', style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w800))),
                      ),
                      IconButton(
                          tooltip: 'Zyada karein',
                          visualDensity: VisualDensity.compact,
                          onPressed: qty >= 500 ? null : () => onChanged(qty + 1),
                          icon: const Icon(Icons.add, size: 20)),
                    ]),
                  ),
        ]),
      ),
    );
  }
}
