import 'package:flutter/material.dart';
import 'package:flutter_core/flutter_core.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../app/providers.dart';
import '../../offers/domain/models.dart';
import '../../offers/presentation/offer_card.dart';
import '../application/shift_controller.dart';

/// Rider home: online switch, incoming offer, active jobs, wallet.
class ShiftScreen extends ConsumerWidget {
  const ShiftScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final s = ref.watch(shiftProvider);
    final c = ref.read(shiftProvider.notifier);
    final t = Theme.of(context).textTheme;
    ref.listen(shiftProvider.select((x) => x.error), (_, e) {
      if (e != null) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e)));
    });

    return Scaffold(
      appBar: AppBar(
        title: const Text('SAB KUCH Rider'),
        actions: [
          const LangButton(compact: true),
          IconButton(tooltip: tx('My account', 'میرا حساب'), icon: const Icon(Icons.receipt_long), onPressed: () => context.push('/ledger')),
          IconButton(tooltip: tx('Log out', 'لاگ آؤٹ'), icon: const Icon(Icons.logout), onPressed: () => ref.read(sessionProvider.notifier).signOut()),
        ],
      ),
      body: Stack(children: [
        RefreshIndicator(
          onRefresh: c.refresh,
          child: ListView(padding: const EdgeInsets.fromLTRB(16, 0, 16, 24), children: [
            Card(
              color: s.online ? SkColors.ok : SkColors.plum,
              child: SwitchListTile(
                contentPadding: const EdgeInsets.symmetric(horizontal: 18, vertical: 10),
                value: s.online,
                onChanged: s.busy ? null : c.setOnline,
                activeThumbColor: Colors.white,
                title: Text(s.online ? tx('You are online', 'آپ آن لائن ہیں') : tx('You are offline', 'آپ آف لائن ہیں'),
                    style: t.titleLarge!.copyWith(color: Colors.white, fontWeight: FontWeight.w900)),
                subtitle: Text(s.online ? tx('You will get nearby orders', 'قریب کے آرڈر آپ کو ملیں گے') : tx('Turn on to start work', 'کام شروع کرنے کے لیے آن کریں'),
                    style: const TextStyle(color: Colors.white70)),
              ),
            ),
            if (s.online) _GpsStatus(queued: s.gpsQueued),
            if (s.wallet != null) _WalletCard(w: s.wallet!, onOpen: () => context.push('/money'), onAdd: () => context.push('/money?add=1')),
            Align(
              alignment: Alignment.centerRight,
              child: TextButton.icon(onPressed: () => context.push('/ledger'), icon: const Icon(Icons.receipt_long), label: Text(tx('My full account', 'میرا پورا حساب'))),
            ),
            const SizedBox(height: 12),
            Text(tx('Your orders', 'آپ کے آرڈر'), style: t.titleMedium!.copyWith(fontWeight: FontWeight.w800)),
            if (s.jobs.isEmpty)
              Padding(
                padding: const EdgeInsets.symmetric(vertical: 28),
                child: Column(children: [
                  Icon(s.online ? Icons.radar : Icons.bedtime_outlined, size: 48, color: Colors.black26),
                  const SizedBox(height: 8),
                  Text(s.online ? tx('Waiting for a new order…', 'نئے آرڈر کا انتظار…') : tx('Go online to take orders', 'آن لائن ہو کر آرڈر لیں'), style: const TextStyle(color: Colors.black54)),
                ]),
              ),
            for (final j in s.jobs)
              Card(
                child: ListTile(
                  onTap: () => context.push('/job/${j.id}'),
                  leading: CircleAvatar(
                    backgroundColor: j.pickedUp ? SkColors.brand : SkColors.plum,
                    child: Icon(j.pickedUp ? Icons.home : Icons.local_pharmacy, color: Colors.white),
                  ),
                  title: Text('#${j.number} · ${j.pickedUp ? 'Customer ke paas jayein' : 'Pharmacy se uthayein'}', style: const TextStyle(fontWeight: FontWeight.w700)),
                  subtitle: Text(j.pickedUp ? j.address : '${j.storeName}, ${j.storeAddress}'),
                  trailing: const Icon(Icons.chevron_right),
                ),
              ),
          ]),
        ),
        if (s.offer != null)
          Positioned.fill(
            child: ColoredBox(
              color: Colors.black54,
              child: SafeArea(
                child: Align(
                  alignment: Alignment.bottomCenter,
                  child: OfferCard(offer: s.offer!, onAccept: () => c.respond(true), onDecline: () => c.respond(false), onExpired: c.offerExpired),
                ),
              ),
            ),
          ),
      ]),
    );
  }
}

class _WalletCard extends StatelessWidget {
  const _WalletCard({required this.w, required this.onOpen, required this.onAdd});
  final RiderWallet w;
  final VoidCallback onOpen, onAdd;
  @override
  Widget build(BuildContext context) => w.advance ? _advance() : _credit();

  /// Advance (peshgi): the prepaid balance, and a clear "add money" when it is below the minimum.
  Widget _advance() {
    final low = w.lowBalance;
    return Card(
      clipBehavior: Clip.antiAlias,
      child: InkWell(
        onTap: onOpen,
        child: Container(
          padding: const EdgeInsets.all(16),
          decoration: const BoxDecoration(
            gradient: LinearGradient(colors: [Color(0xFF241A3A), Color(0xFF4B2C6F)], begin: Alignment.topLeft, end: Alignment.bottomRight),
          ),
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Row(children: [
              const Icon(Icons.account_balance_wallet, color: Colors.white70, size: 18),
              const SizedBox(width: 6),
              Text(tx('Advance balance', 'پیشگی بیلنس'), style: const TextStyle(color: Colors.white70, fontWeight: FontWeight.w700)),
              const Spacer(),
              const Icon(Icons.chevron_right, color: Colors.white70),
            ]),
            const SizedBox(height: 4),
            Text(rupees(w.balance), style: const TextStyle(color: Colors.white, fontSize: 32, fontWeight: FontWeight.w900)),
            const SizedBox(height: 6),
            Text(
              low
                  ? tx('Below the minimum ${rupees(w.minBalance)}: no new orders until you add money.', 'کم از کم ${rupees(w.minBalance)} سے کم ہے: رقم ڈالنے تک نئے آرڈر نہیں آئیں گے۔')
                  : tx('Commission and delivery share come off this balance after each cash order.', 'ہر کیش آرڈر کے بعد کمیشن اور ڈیلیوری کا حصہ اسی بیلنس سے کٹتا ہے۔'),
              style: TextStyle(color: low ? const Color(0xFFFFC56B) : Colors.white70, fontSize: 13, fontWeight: low ? FontWeight.w700 : FontWeight.w400),
            ),
            const SizedBox(height: 12),
            SizedBox(
              width: double.infinity,
              child: FilledButton.icon(
                style: FilledButton.styleFrom(backgroundColor: low ? SkColors.brand : Colors.white, foregroundColor: low ? Colors.white : SkColors.plum, minimumSize: const Size.fromHeight(46)),
                onPressed: onAdd,
                icon: const Icon(Icons.add_circle),
                label: Text(tx('Add money', 'رقم ڈالیں')),
              ),
            ),
          ]),
        ),
      ),
    );
  }

  /// Credit (udhaar): company cash in hand against the limit, own earnings separate.
  Widget _credit() {
    final used = w.codLimit <= 0 ? 0.0 : (w.cashInHand / w.codLimit).clamp(0.0, 1.0);
    return Card(
      child: InkWell(
        borderRadius: BorderRadius.circular(16),
        onTap: onOpen,
        child: Padding(
          padding: const EdgeInsets.all(14),
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Row(children: [
              Expanded(child: _Fig(label: tx('To deposit with the company', 'کمپنی کو جمع کروانا ہے'), value: rupees(w.cashInHand))),
              Expanded(child: _Fig(label: tx('Your own earnings', 'آپ کی اپنی کمائی'), value: rupees(w.earned))),
            ]),
            const SizedBox(height: 10),
            ClipRRect(
              borderRadius: BorderRadius.circular(9),
              child: LinearProgressIndicator(value: used, minHeight: 8, color: used > .8 ? SkColors.brand : SkColors.ok, backgroundColor: SkColors.line),
            ),
            const SizedBox(height: 4),
            Text(tx('All cash taken from customers belongs to the company: limit ${rupees(w.codLimit)}. When you reach the limit, hand it in. Your earnings are separate and paid to you every week.', 'کسٹمرز سے لیا پورا کیش کمپنی کا ہے: حد ${rupees(w.codLimit)}۔ حد پوری ہو تو جمع کروائیں۔ آپ کی کمائی اس سے الگ ہے، ہر ہفتے آپ کو ملتی ہے۔'),
                style: const TextStyle(fontSize: 13, color: Colors.black54)),
            if (w.cashInHand > 0) ...[
              const SizedBox(height: 8),
              Align(
                alignment: AlignmentDirectional.centerStart,
                child: TextButton.icon(onPressed: onAdd, icon: const Icon(Icons.upload), label: Text(tx('Hand in cash', 'کیش جمع کروائیں'))),
              ),
            ],
          ]),
        ),
      ),
    );
  }
}

class _Fig extends StatelessWidget {
  const _Fig({required this.label, required this.value});
  final String label, value;
  @override
  Widget build(BuildContext context) => Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text(label, style: const TextStyle(color: Colors.black54, fontSize: 13)),
        Text(value, style: const TextStyle(fontSize: 22, fontWeight: FontWeight.w900)),
      ]);
}

/// Tells the rider the app keeps sharing location with the screen off, and whether points are waiting for network.
class _GpsStatus extends StatelessWidget {
  const _GpsStatus({required this.queued});
  final int queued;

  @override
  Widget build(BuildContext context) {
    final waiting = queued > 0;
    return Padding(
      padding: const EdgeInsets.fromLTRB(4, 2, 4, 6),
      child: Row(children: [
        Icon(waiting ? Icons.cloud_off : Icons.my_location, size: 18, color: waiting ? SkColors.warn : SkColors.ok),
        const SizedBox(width: 8),
        Expanded(
          child: Text(
            waiting
                ? tx('Weak network: $queued location points are saved and will be sent when the signal returns', 'نیٹ ورک کمزور ہے: $queued لوکیشن پوائنٹس محفوظ ہیں، سگنل آتے ہی بھیج دیے جائیں گے')
                : tx('Location is live. You can lock the phone or open another app, location keeps running.', 'لوکیشن لائیو ہے۔ فون لاک کریں یا دوسری ایپ کھولیں، لوکیشن چلتی رہے گی۔'),
            style: TextStyle(color: waiting ? SkColors.warn : Colors.black54, fontSize: 13),
          ),
        ),
      ]),
    );
  }
}
