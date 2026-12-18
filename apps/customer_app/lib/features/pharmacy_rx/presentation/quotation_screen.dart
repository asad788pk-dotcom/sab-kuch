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
        title: Text(tx('Reject this bill?', 'یہ بل رد کریں؟')),
        content: Text(tx("This pharmacy's bill will be closed. Other pharmacies can still send bills.", 'اس فارمیسی کا بل بند ہو جائے گا۔ دوسری فارمیسیوں کے بل پھر بھی آ سکتے ہیں۔')),
        actions: [
          TextButton(onPressed: () => Navigator.pop(c, false), child: Text(tx('Back', 'واپس'))),
          FilledButton(
              style: FilledButton.styleFrom(backgroundColor: Theme.of(c).colorScheme.error),
              onPressed: () => Navigator.pop(c, true),
              child: Text(tx('Yes, reject', 'ہاں، رد کریں'))),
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
    final discount = q.discountFor(_subtotal);
    final total = _subtotal - discount + q.deliveryFee;
    final empty = _subtotal <= 0;
    return Scaffold(
      appBar: AppBar(
        title: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text(q.storeName),
          Text(
              [
                '${(q.distanceM / 1000).toStringAsFixed(1)} km',
                if (q.validUntil != null)
                  tx("Price fixed until ${q.validUntil!.hour.toString().padLeft(2, '0')}:${q.validUntil!.minute.toString().padLeft(2, '0')}", "قیمت ${q.validUntil!.hour.toString().padLeft(2, '0')}:${q.validUntil!.minute.toString().padLeft(2, '0')} تک پکی"),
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
                    ? tx('The pharmacist checked your prescription and verified this list.', 'فارماسسٹ نے آپ کا نسخہ چیک کر کے یہ فہرست تصدیق کی ہے۔')
                    : tx('The pharmacist checked your prescription and calculated: ${SupplyChoice.describe(q.supplyDays)}.', 'فارماسسٹ نے آپ کا نسخہ چیک کر کے ${SupplyChoice.describe(q.supplyDays)} کا حساب لگایا ہے۔'),
                style: const TextStyle(color: SkColors.ok, fontWeight: FontWeight.w600)),
          ),
        ),
        Padding(
          padding: EdgeInsets.fromLTRB(4, 8, 4, 4),
          child: Text(tx('Keep as much medicine as you need: decrease, increase or remove. The bill changes by itself. If you change a quantity, the pharmacy gets an "order update" message and the pharmacist checks the new quantity before packing.', 'جتنی دوائی چاہیے اتنی رکھیں: کم کریں، بڑھائیں یا ہٹا دیں۔ بل خود بدل جائے گا۔ تعداد بدلی تو فارمیسی کو "آرڈر اپ ڈیٹ" کا پیغام جائے گا اور فارماسسٹ نئی تعداد چیک کر کے پیک کرے گا۔'),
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
            label: Text(tx('Talk to the pharmacy (text or voice)', 'فارمیسی سے بات کریں (لکھ کر یا آواز)')),
          ),
        if (q.note != null)
          Card(child: Padding(padding: const EdgeInsets.all(14), child: Text(tx('Pharmacist: ${q.note}', 'فارماسسٹ: ${q.note}')))),
        Card(
          child: Padding(
            padding: const EdgeInsets.all(14),
            child: Column(children: [
              _row(tx('Medicines (full rate)', 'دوائیاں (پورا ریٹ)'), rupees(_subtotal)),
              if (discount > 0)
                _row(tx('Pharmacy discount (${_pct(q.discountPct)}%)', 'فارمیسی ڈسکاؤنٹ (${_pct(q.discountPct)}%)'), '- ${rupees(discount)}',
                    color: SkColors.ok),
              _row(tx('Delivery (${(q.distanceM / 1000).toStringAsFixed(1)} km)', 'ڈیلیوری (${(q.distanceM / 1000).toStringAsFixed(1)} km)'), rupees(q.deliveryFee)),
              const Divider(),
              _row(tx('Total', 'کل'), rupees(total), bold: true),
              if (discount > 0 && discount >= q.deliveryFee)
                Align(
                    alignment: Alignment.centerLeft,
                    child: Text(tx('The discount covers your delivery.', 'ڈسکاؤنٹ سے آپ کی ڈیلیوری پوری ہو گئی۔'), style: TextStyle(color: SkColors.ok))),
              if (_changed)
                Align(
                    alignment: Alignment.centerLeft,
                    child: Text(tx('You changed quantities: the new bill goes to the pharmacy marked "order update". The pharmacist checks the new quantities and accepts (if a medicine is short, a new bill comes to you for approval).', 'آپ نے تعداد بدلی ہے: نیا بل "آرڈر اپ ڈیٹ" کے نشان کے ساتھ فارمیسی کو جائے گا۔ فارماسسٹ نئی تعداد چیک کر کے قبول کرے گا (کوئی دوائی اتنی نہ ہو تو نیا بل آپ کی منظوری کے لیے آئے گا)۔'),
                        style: TextStyle(color: SkColors.ok))),
            ]),
          ),
        ),
        const SizedBox(height: 16),
        Text(tx('Payment', 'ادائیگی'), style: t.titleMedium!.copyWith(fontWeight: FontWeight.w800)),
        // Cash on delivery only for now (JazzCash / Easypaisa come once their merchant accounts are ready).
        Card(
          child: ListTile(
            leading: const Icon(Icons.payments_outlined, color: SkColors.ok),
            title: Text(_pay.label, style: const TextStyle(fontWeight: FontWeight.w700)),
            subtitle: Text(tx('Pay the rider in cash when the medicine arrives. JazzCash / Easypaisa coming soon.', 'دوائی ملنے پر رائیڈر کو کیش دیں۔ جاز کیش / ایزی پیسہ جلد آ رہے ہیں۔')),
            trailing: const Icon(Icons.check_circle, color: SkColors.ok),
          ),
        ),
        if (_error != null) Text(_error!, style: TextStyle(color: Theme.of(context).colorScheme.error)),
        const SizedBox(height: 8),
        FilledButton(
          onPressed: _busy || empty ? null : _accept,
          child: Text(_busy ? tx('Placing order…', 'آرڈر لگ رہا ہے…') : empty ? tx('Keep at least one medicine', 'کم از کم ایک دوائی رکھیں') : tx('Place order · ${rupees(total)}', 'آرڈر لگائیں · ${rupees(total)}')),
        ),
        const SizedBox(height: 6),
        OutlinedButton.icon(
          onPressed: _busy ? null : _reject,
          style: OutlinedButton.styleFrom(foregroundColor: Theme.of(context).colorScheme.error),
          icon: const Icon(Icons.close),
          label: Text(tx('Reject this bill', 'یہ بل رد کریں')),
        ),
        // Medicine together with grocery, cosmetics or food from other shops: one cart, one payment, separate bills.
        TextButton.icon(
          onPressed: _busy || empty ? null : _keepInCart,
          icon: const Icon(Icons.add_shopping_cart),
          label: Text(tx('Put in cart (order together with items from other shops)', 'کارٹ میں رکھیں (دوسری دکانوں کے سامان کے ساتھ منگوائیں)')),
        ),
      ]),
    );
  }

  Widget _row(String a, String b, {bool bold = false, Color? color}) => Padding(
        padding: const EdgeInsets.symmetric(vertical: 3),
        child: Row(children: [
          Expanded(child: Text(a, style: TextStyle(fontWeight: bold ? FontWeight.w800 : null, color: color))),
          Text(b, style: TextStyle(fontWeight: bold ? FontWeight.w800 : FontWeight.w600, color: color)),
        ]),
      );

  /// 10.0 -> "10", 7.5 -> "7.5".
  static String _pct(double p) => p == p.roundToDouble() ? p.toInt().toString() : p.toString();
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
                tx('${rupees(i.unitPrice)} per ${i.unitLabel}', '${rupees(i.unitPrice)} فی ${i.unitLabel}'),
                if (i.isSubstitute) tx('Substitute (same medicine, another company)', 'متبادل (وہی دوائی، دوسری کمپنی)'),
                if (!i.isAvailable) tx('Not available right now', 'اس وقت موجود نہیں'),
                if (i.note != null) i.note!,
              ].join('\n'), style: const TextStyle(color: Colors.black54)),
              if (i.isAvailable && !removed) Text(rupees(qty * i.unitPrice), style: const TextStyle(fontWeight: FontWeight.w800)),
            ]),
          ),
          if (i.isAvailable)
            removed
                ? TextButton(onPressed: () => onChanged(i.quantity), child: Text(tx('Add back', 'واپس ڈالیں')))
                : Container(
                    // Figma "Qty Stepper": one bordered box, - | n | +
                    decoration: BoxDecoration(border: Border.all(color: SkColors.line), borderRadius: BorderRadius.circular(10)),
                    child: Row(mainAxisSize: MainAxisSize.min, children: [
                      IconButton(
                        tooltip: qty == 1 ? tx('Remove', 'ہٹا دیں') : tx('Decrease', 'کم کریں'),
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
                            label: tx('${i.name} quantity', '${i.name} تعداد'), child: Text('$qty', style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w800))),
                      ),
                      IconButton(
                          tooltip: tx('Increase', 'زیادہ کریں'),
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
