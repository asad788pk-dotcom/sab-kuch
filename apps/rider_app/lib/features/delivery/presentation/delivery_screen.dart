import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_core/flutter_core.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../offers/domain/models.dart';
import '../../shift/application/shift_controller.dart';

/// One job: go to the pharmacy, mark picked up, go to the customer, enter their 4-digit OTP.
class DeliveryScreen extends ConsumerStatefulWidget {
  const DeliveryScreen({super.key, required this.jobId});
  final String jobId;
  @override
  ConsumerState<DeliveryScreen> createState() => _DeliveryScreenState();
}

class _DeliveryScreenState extends ConsumerState<DeliveryScreen> {
  final _otp = TextEditingController();
  bool _busy = false;
  String? _error;

  Future<void> _do(Future<void> Function() f) async {
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await f();
    } catch (e) {
      setState(() => _error = '$e'.startsWith('Exception: ') ? '$e'.substring(11) : friendlyError(e));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final s = ref.watch(shiftProvider);
    final job = s.jobs.where((j) => j.id == widget.jobId).firstOrNull;
    final c = ref.read(shiftProvider.notifier);
    if (job == null) {
      return Scaffold(
        appBar: AppBar(),
        body: Center(
          child: Column(mainAxisSize: MainAxisSize.min, children: [
            const Icon(Icons.check_circle, color: SkColors.ok, size: 80),
            const SizedBox(height: 10),
            const Text('Order deliver ho gaya. Shabash!', style: TextStyle(fontSize: 20, fontWeight: FontWeight.w800)),
            const SizedBox(height: 16),
            FilledButton(onPressed: () => context.go('/'), child: const Text('Agla order')),
          ]),
        ),
      );
    }
    final me = s.me;
    return Scaffold(
      appBar: AppBar(title: Text('Order #${job.number}')),
      body: ListView(padding: const EdgeInsets.fromLTRB(16, 0, 16, 24), children: [
        ClipRRect(
          borderRadius: BorderRadius.circular(16),
          child: SizedBox(
            height: 240,
            child: SkMap(
              center: job.pickedUp ? job.drop : job.store,
              zoom: 14,
              route: [if (me != null) me, if (!job.pickedUp) job.store, job.drop],
              markers: [
                if (!job.pickedUp) skPin(job.store, icon: Icons.local_pharmacy, color: SkColors.plum),
                skPin(job.drop, icon: Icons.home, color: SkColors.ok),
                if (me != null) skPin(me, icon: Icons.two_wheeler, color: SkColors.brand, size: 46),
              ],
            ),
          ),
        ),
        _Stop(
          n: 1,
          done: job.pickedUp,
          title: 'Pharmacy: ${job.storeName}',
          lines: [job.storeAddress, if (job.storePhone != null) 'Phone: ${job.storePhone}'],
          action: job.pickedUp ? null : FilledButton(onPressed: _busy ? null : () => _do(() => c.pickedUp(job)), child: const Text('Dawai le li, order utha liya')),
        ),
        _Stop(
          n: 2,
          done: false,
          active: job.pickedUp,
          title: 'Customer ka ghar',
          lines: [job.address, job.cashToCollect > 0 ? 'Cash lena hai: ${rupees(job.cashToCollect)}' : 'Payment ho chuki hai, cash nahi lena'],
          action: !job.pickedUp
              ? null
              : Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                  const Text('Customer se 4 hindson ka code poochein aur yahan likhein:'),
                  const SizedBox(height: 8),
                  TextField(
                    controller: _otp,
                    keyboardType: TextInputType.number,
                    maxLength: 4,
                    textAlign: TextAlign.center,
                    inputFormatters: [FilteringTextInputFormatter.digitsOnly],
                    style: const TextStyle(fontSize: 30, fontWeight: FontWeight.w900, letterSpacing: 18),
                    decoration: const InputDecoration(counterText: '', hintText: '• • • •'),
                  ),
                  const SizedBox(height: 8),
                  FilledButton(
                    style: FilledButton.styleFrom(backgroundColor: SkColors.ok),
                    onPressed: _busy ? null : () {
                      if (_otp.text.length != 4) return setState(() => _error = 'Poora 4 hindson ka code likhein.');
                      _do(() => c.deliver(job, _otp.text));
                    },
                    child: const Text('Deliver ho gaya'),
                  ),
                ]),
        ),
        if (_error != null) Padding(padding: const EdgeInsets.only(top: 10), child: Text(_error!, style: const TextStyle(color: Colors.red, fontWeight: FontWeight.w600))),
      ]),
    );
  }
}

class _Stop extends StatelessWidget {
  const _Stop({required this.n, required this.done, this.active = true, required this.title, required this.lines, this.action});
  final int n;
  final bool done, active;
  final String title;
  final List<String> lines;
  final Widget? action;

  @override
  Widget build(BuildContext context) => Opacity(
        opacity: active || done ? 1 : .5,
        child: Card(
          child: Padding(
            padding: const EdgeInsets.all(14),
            child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
              Row(children: [
                CircleAvatar(radius: 14, backgroundColor: done ? SkColors.ok : SkColors.brand, child: done ? const Icon(Icons.check, size: 16, color: Colors.white) : Text('$n', style: const TextStyle(color: Colors.white))),
                const SizedBox(width: 10),
                Expanded(child: Text(title, style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 16))),
              ]),
              const SizedBox(height: 6),
              for (final l in lines) Text(l),
              if (action != null) ...[const SizedBox(height: 12), action!],
            ]),
          ),
        ),
      );
}
