import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_core/flutter_core.dart';

import '../domain/models.dart';

/// Incoming job with a countdown. When time runs out the server offers it to the next rider.
class OfferCard extends StatefulWidget {
  const OfferCard({super.key, required this.offer, required this.onAccept, required this.onDecline, required this.onExpired});
  final Offer offer;
  final VoidCallback onAccept, onDecline, onExpired;
  @override
  State<OfferCard> createState() => _OfferCardState();
}

class _OfferCardState extends State<OfferCard> {
  late Timer _t;

  @override
  void initState() {
    super.initState();
    _t = Timer.periodic(const Duration(milliseconds: 250), (_) {
      if (widget.offer.secondsLeft <= 0) {
        _t.cancel();
        widget.onExpired();
      } else {
        setState(() {});
      }
    });
  }

  @override
  void dispose() {
    _t.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final o = widget.offer;
    final left = o.secondsLeft;
    final t = Theme.of(context).textTheme;
    return Card(
      margin: const EdgeInsets.all(12),
      child: Padding(
        padding: const EdgeInsets.all(18),
        child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Row(children: [
            Expanded(child: Text(tx('New order!', 'نیا آرڈر!'), style: t.headlineSmall!.copyWith(fontWeight: FontWeight.w900))),
            SizedBox(
              width: 52,
              height: 52,
              child: Stack(alignment: Alignment.center, children: [
                CircularProgressIndicator(value: left / o.ttlSec, strokeWidth: 5, color: SkColors.brand, backgroundColor: SkColors.line),
                Text('$left', style: const TextStyle(fontWeight: FontWeight.w900, fontSize: 18)),
              ]),
            ),
          ]),
          const SizedBox(height: 10),
          _row(Icons.local_pharmacy, o.storeName, tx('${(o.distanceToStoreM / 1000).toStringAsFixed(1)} km away', '${(o.distanceToStoreM / 1000).toStringAsFixed(1)} کلومیٹر دور')),
          _row(Icons.home, tx('To customer', 'کسٹمر تک'), '${o.tripKm.toStringAsFixed(1)} km'),
          const Divider(height: 24),
          Row(children: [
            Expanded(child: _big(tx('Your earnings', 'آپ کی کمائی'), rupees(o.riderFee), SkColors.ok)),
            Expanded(child: _big(o.codAmount > 0 ? tx('Collect cash', 'کیش لینا ہے') : tx('Online paid', 'آن لائن ادا شدہ'), o.codAmount > 0 ? rupees(o.codAmount) : 'Rs 0', SkColors.plum)),
          ]),
          if (o.payStoreAmount > 0)
            Container(
              margin: const EdgeInsets.only(top: 12),
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
              decoration: BoxDecoration(color: const Color(0xFFFFF4E5), borderRadius: BorderRadius.circular(12)),
              child: Row(children: [
                const Icon(Icons.storefront, color: SkColors.warn),
                const SizedBox(width: 10),
                Expanded(child: Text(tx('Pay the shop in cash at pickup', 'پیک اٹھاتے وقت دکان کو نقد دیں'), style: const TextStyle(fontWeight: FontWeight.w700))),
                Text(rupees(o.payStoreAmount), style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w900, color: SkColors.warn)),
              ]),
            ),
          const SizedBox(height: 16),
          FilledButton(onPressed: widget.onAccept, child: Text(tx('Accept', 'قبول کریں'))),
          const SizedBox(height: 8),
          OutlinedButton(onPressed: widget.onDecline, child: Text(tx('Skip', 'چھوڑ دیں'))),
        ]),
      ),
    );
  }

  Widget _row(IconData i, String a, String b) => Padding(
        padding: const EdgeInsets.symmetric(vertical: 4),
        child: Row(children: [Icon(i, color: SkColors.plum), const SizedBox(width: 10), Expanded(child: Text(a, style: const TextStyle(fontWeight: FontWeight.w600))), Text(b)]),
      );

  Widget _big(String label, String v, Color c) => Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text(label, style: const TextStyle(color: Colors.black54, fontSize: 13)),
        Text(v, style: TextStyle(fontSize: 24, fontWeight: FontWeight.w900, color: c)),
      ]);
}
