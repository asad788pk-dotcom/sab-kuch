import 'package:flutter/foundation.dart' show kIsWeb;
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_core/flutter_core.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../app/config.dart';
import '../../app/providers.dart';

/// The company helpline (SUPPORT_PHONE on the server). Shops and riders never see the customer's number,
/// so every call goes here. null = not set yet on this server.
final _contactProvider = FutureProvider.autoDispose<Map?>((ref) async {
  if (demoMode) return const {'helpline': '0300-0000000', 'hours': '9am - 11pm'};
  final r = await ref.watch(apiClientProvider).dio.get('/support/contact');
  return r.data as Map?;
});

/// The customer's own complaints, newest first.
final _ticketsProvider = FutureProvider.autoDispose<List>((ref) async {
  if (demoMode) return const [];
  final r = await ref.watch(apiClientProvider).dio.get('/support/tickets/mine');
  return r.data as List;
});

const _kinds = [
  ('late', 'Order der se aaya / nahi aaya'),
  ('wrong_item', 'Ghalat cheez aayi'),
  ('missing_item', 'Koi cheez kam aayi'),
  ('damaged', 'Cheez tooti / kharab aayi'),
  ('payment', 'Paison ka masla'),
  ('rider', 'Rider ka rawaiya'),
  ('business', 'Dukaan / service wale ka masla'),
  ('app_problem', 'App theek nahi chal rahi'),
  ('suggestion', 'Mashwara'),
  ('other', 'Kuch aur'),
];

const _statusWords = {
  'open': 'Darj ho gayi',
  'in_progress': 'Kaam ho raha hai',
  'waiting': 'Aap ke jawab ka intezar',
  'resolved': 'Hal ho gayi',
  'closed': 'Band',
};

/// "Madad" tab: profile, helpline, complaints, common questions, logout.
class HelpScreen extends ConsumerWidget {
  const HelpScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final phone = ref.watch(sessionProvider)?.phone ?? '';
    final contact = ref.watch(_contactProvider).valueOrNull;
    final helpline = contact?['helpline'] as String?;
    final tickets = ref.watch(_ticketsProvider).valueOrNull ?? const [];
    const faq = [
      ('Order kaise lagta hai?', 'Dukaan kholein, saman cart mein daalein aur "Order lagayein" dabayein. Dawai ke liye nuskhe ki tasveer bhejein; pharmacy qeemat bhejti hai, aap haan karein to order lagta hai.'),
      ('Payment kaise hogi?', 'Abhi sirf ghar par cash: saman haath mein milne par rider ko dein.'),
      ('Delivery code kya hai?', 'Order par 4 hindson ka code aata hai. Saman aur packet check kar ke hi rider ko batayein.'),
      ('Mera data mehfooz hai?', 'Dukaan aur rider ko aap ka number nahi dikhta. SAB KUCH kabhi phone ya SMS par code ya password nahi maangta.'),
    ];
    return Scaffold(
      appBar: AppBar(title: const Text('Madad')),
      body: RefreshIndicator(
        onRefresh: () async {
          ref.invalidate(_contactProvider);
          ref.invalidate(_ticketsProvider);
        },
        child: ListView(padding: const EdgeInsets.fromLTRB(16, 0, 16, 24), children: [
          Card(
            child: ListTile(
              leading: const CircleAvatar(backgroundColor: Color(0xFFFFEDE8), child: Icon(Icons.person_outline, color: SkColors.brand)),
              title: const Text('Mera profile', style: TextStyle(fontWeight: FontWeight.w700)),
              subtitle: Text(phone),
              trailing: const Icon(Icons.chevron_right),
              onTap: () => context.push('/profile'),
            ),
          ),
          if (helpline != null && helpline.isNotEmpty)
            Card(
              child: ListTile(
                leading: const CircleAvatar(backgroundColor: Color(0xFFE6F4EA), child: Icon(Icons.call, color: SkColors.ok)),
                title: const Text('SAB KUCH helpline', style: TextStyle(fontWeight: FontWeight.w700)),
                subtitle: Text('$helpline${contact?['hours'] != null ? ' · ${contact!['hours']}' : ''}'),
                trailing: const Icon(Icons.chevron_right),
                onTap: () => _call(context, helpline),
              ),
            ),
          Card(
            child: ListTile(
              leading: const CircleAvatar(backgroundColor: Color(0xFFFFF4E0), child: Icon(Icons.report_outlined, color: Colors.orange)),
              title: const Text('Shikayat ya masla batayein', style: TextStyle(fontWeight: FontWeight.w700)),
              subtitle: const Text('Order mein koi kami ho to yahan likhein, SAB KUCH ki team jawab degi'),
              trailing: const Icon(Icons.chevron_right),
              onTap: () async {
                final done = await showModalBottomSheet<String>(
                  context: context,
                  isScrollControlled: true,
                  builder: (_) => const _ComplaintSheet(),
                );
                if (done != null && context.mounted) {
                  ref.invalidate(_ticketsProvider);
                  ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('Shikayat darj ho gayi: $done')));
                }
              },
            ),
          ),
          if (tickets.isNotEmpty) ...[
            const Padding(
              padding: EdgeInsets.fromLTRB(4, 12, 4, 4),
              child: Text('Meri shikayaat', style: TextStyle(fontWeight: FontWeight.w800, fontSize: 16)),
            ),
            for (final t in tickets.take(10))
              Card(
                child: ListTile(
                  dense: true,
                  title: Text('${(t as Map)['ticket_number']} · ${t['subject']}', maxLines: 1, overflow: TextOverflow.ellipsis),
                  subtitle: Text([
                    _statusWords[t['status']] ?? '${t['status']}',
                    if (t['order_number'] != null) 'Order ${t['order_number']}',
                    if (t['resolution'] != null && '${t['resolution']}'.isNotEmpty) 'Jawab: ${t['resolution']}',
                  ].join(' · ')),
                ),
              ),
          ],
          const Padding(
            padding: EdgeInsets.fromLTRB(4, 12, 4, 4),
            child: Text('Aam sawal', style: TextStyle(fontWeight: FontWeight.w800, fontSize: 16)),
          ),
          for (final (q, a) in faq)
            Card(child: ExpansionTile(title: Text(q, style: const TextStyle(fontWeight: FontWeight.w600)), children: [
              Padding(padding: const EdgeInsets.fromLTRB(16, 0, 16, 14), child: Text(a)),
            ])),
          const SizedBox(height: 12),
          OutlinedButton.icon(
            icon: const Icon(Icons.logout),
            label: const Text('Logout'),
            onPressed: () async {
              await ref.read(sessionProvider.notifier).signOut();
              if (context.mounted) context.go('/login');
            },
          ),
        ]),
      ),
    );
  }

  Future<void> _call(BuildContext context, String number) async {
    final digits = number.replaceAll(RegExp(r'[^0-9+]'), '');
    final ok = await launchUrl(Uri.parse('tel:$digits'),
        mode: kIsWeb ? LaunchMode.platformDefault : LaunchMode.externalApplication);
    if (!ok && context.mounted) {
      await Clipboard.setData(ClipboardData(text: number));
      if (context.mounted) {
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('Number copy ho gaya: $number')));
      }
    }
  }
}

/// A short complaint: what went wrong, which order (optional) and a few words.
class _ComplaintSheet extends ConsumerStatefulWidget {
  const _ComplaintSheet();

  @override
  ConsumerState<_ComplaintSheet> createState() => _ComplaintSheetState();
}

class _ComplaintSheetState extends ConsumerState<_ComplaintSheet> {
  String _kind = 'late';
  final _order = TextEditingController();
  final _text = TextEditingController();
  bool _busy = false;
  String? _err;

  @override
  void dispose() {
    _order.dispose();
    _text.dispose();
    super.dispose();
  }

  Future<void> _send() async {
    final words = _text.text.trim();
    if (words.length < 5) {
      setState(() => _err = 'Thora sa likhein ke kya hua.');
      return;
    }
    setState(() => (_busy = true, _err = null));
    try {
      if (demoMode) {
        if (mounted) Navigator.of(context).pop('SK-DEMO');
        return;
      }
      final r = await ref.read(apiClientProvider).dio.post('/support/tickets', data: {
        'category': _kind,
        'subject': _kinds.firstWhere((k) => k.$1 == _kind).$2,
        'description': words,
        if (_order.text.trim().isNotEmpty) 'orderNumber': _order.text.trim().toUpperCase(),
      });
      if (mounted) Navigator.of(context).pop('${(r.data as Map)['ticketNumber']}');
    } catch (e) {
      if (mounted) setState(() => _err = friendlyError(e));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: EdgeInsets.fromLTRB(16, 16, 16, 16 + MediaQuery.of(context).viewInsets.bottom),
      child: SingleChildScrollView(
        child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          const Text('Shikayat ya masla', style: TextStyle(fontWeight: FontWeight.w800, fontSize: 18)),
          const SizedBox(height: 12),
          DropdownButtonFormField<String>(
            initialValue: _kind,
            isExpanded: true,
            decoration: const InputDecoration(labelText: 'Kya hua?'),
            items: [for (final k in _kinds) DropdownMenuItem(value: k.$1, child: Text(k.$2))],
            onChanged: (v) => setState(() => _kind = v ?? _kind),
          ),
          const SizedBox(height: 10),
          TextField(
            controller: _order,
            inputFormatters: [LengthLimitingTextInputFormatter(30)],
            textCapitalization: TextCapitalization.characters,
            decoration: const InputDecoration(labelText: 'Order number (ikhtiyari)', hintText: 'MUL-261215-00012'),
          ),
          const SizedBox(height: 10),
          TextField(
            controller: _text,
            maxLines: 4,
            maxLength: 1000,
            decoration: const InputDecoration(labelText: 'Kya masla hai? Thora tafseel se likhein'),
          ),
          if (_err != null)
            Padding(
              padding: const EdgeInsets.only(bottom: 8),
              child: Text(_err!, style: TextStyle(color: Theme.of(context).colorScheme.error)),
            ),
          FilledButton(
            onPressed: _busy ? null : _send,
            child: _busy
                ? const SizedBox(width: 20, height: 20, child: CircularProgressIndicator(strokeWidth: 2))
                : const Text('Bhej dein'),
          ),
        ]),
      ),
    );
  }
}
