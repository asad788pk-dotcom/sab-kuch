import 'package:flutter/material.dart';
import 'package:flutter_core/flutter_core.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../app/providers.dart';
import '../domain/models.dart';

/// One pharmacy's verified price list. Customer picks payment and accepts,
/// which turns the quotation into an order.
class QuotationScreen extends ConsumerStatefulWidget {
  const QuotationScreen({super.key, required this.quote});
  final Quotation quote;
  @override
  ConsumerState<QuotationScreen> createState() => _QuotationScreenState();
}

class _QuotationScreenState extends ConsumerState<QuotationScreen> {
  PaymentMethod _pay = PaymentMethod.cod;
  bool _busy = false;
  String? _error;

  Future<void> _accept() async {
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final orderId = await ref.read(rxRepositoryProvider).accept(widget.quote.id, _pay);
      if (mounted) context.go('/order/$orderId?new=1');
    } catch (e) {
      setState(() => _error = friendlyError(e));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final q = widget.quote;
    final t = Theme.of(context).textTheme;
    return Scaffold(
      appBar: AppBar(title: Text(q.storeName)),
      body: ListView(padding: const EdgeInsets.fromLTRB(16, 0, 16, 24), children: [
        const Card(
          color: SkColors.okBg,
          child: Padding(
            padding: EdgeInsets.all(14),
            child: Text('Pharmacist ne aap ka nuskha check kar ke yeh list tasdeeq ki hai.', style: TextStyle(color: SkColors.ok, fontWeight: FontWeight.w600)),
          ),
        ),
        for (final i in q.items)
          Card(
            child: ListTile(
              title: Text(i.name, style: const TextStyle(fontWeight: FontWeight.w700)),
              subtitle: Text([
                '${i.quantity} ${i.unitLabel} × ${rupees(i.unitPrice)}',
                if (i.isSubstitute) 'Mutabadil (wahi dawai, doosri company)',
                if (!i.isAvailable) 'Is waqt maujood nahi',
                if (i.note != null) i.note!,
              ].join('\n')),
              trailing: Text(i.isAvailable ? rupees(i.lineTotal) : '—', style: const TextStyle(fontWeight: FontWeight.w700)),
            ),
          ),
        if (q.note != null)
          Card(child: Padding(padding: const EdgeInsets.all(14), child: Text('Pharmacist: ${q.note}'))),
        Card(
          child: Padding(
            padding: const EdgeInsets.all(14),
            child: Column(children: [
              _row('Dawaiyan', rupees(q.subtotal)),
              _row('Delivery', rupees(q.deliveryFee)),
              const Divider(),
              _row('Kul', rupees(q.total), bold: true),
            ]),
          ),
        ),
        const SizedBox(height: 16),
        Text('Payment', style: t.titleMedium!.copyWith(fontWeight: FontWeight.w800)),
        RadioGroup<PaymentMethod>(
          groupValue: _pay,
          onChanged: (v) => setState(() => _pay = v ?? _pay),
          child: Column(children: [
            for (final m in PaymentMethod.values) RadioListTile<PaymentMethod>(value: m, title: Text(m.label)),
          ]),
        ),
        if (_error != null) Text(_error!, style: TextStyle(color: Theme.of(context).colorScheme.error)),
        const SizedBox(height: 8),
        FilledButton(
          onPressed: _busy ? null : _accept,
          child: Text(_busy ? 'Order lag raha hai…' : 'Order lagayein · ${rupees(q.total)}'),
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
