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

/// Complaint kinds: (code, English, Urdu). The subject sent to the office is the English wording.
const _kinds = [
  ('late', 'Order late / did not arrive', 'آرڈر دیر سے آیا / نہیں آیا'),
  ('wrong_item', 'Wrong item arrived', 'غلط چیز آئی'),
  ('missing_item', 'An item was missing', 'کوئی چیز کم آئی'),
  ('damaged', 'Item broken / damaged', 'چیز ٹوٹی / خراب آئی'),
  ('payment', 'Payment problem', 'پیسوں کا مسئلہ'),
  ('rider', 'Rider behaviour', 'رائیڈر کا رویہ'),
  ('business', 'Problem with the shop / service provider', 'دکان / سروس والے کا مسئلہ'),
  ('app_problem', 'The app is not working properly', 'ایپ ٹھیک نہیں چل رہی'),
  ('suggestion', 'Suggestion', 'مشورہ'),
  ('other', 'Something else', 'کچھ اور'),
];

Map<String, String> get _statusWords => {
      'open': tx('Registered', 'درج ہو گئی'),
      'in_progress': tx('Being worked on', 'کام ہو رہا ہے'),
      'waiting': tx('Waiting for your answer', 'آپ کے جواب کا انتظار'),
      'resolved': tx('Resolved', 'حل ہو گئی'),
      'closed': tx('Closed', 'بند'),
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
    final faq = [
      (tx('How do I place an order?', 'آرڈر کیسے لگتا ہے؟'), tx('Open a shop, add items to the cart and tap "Place order". For medicine, send a photo of the prescription; the pharmacy sends a price and the order is placed when you say yes.', 'دکان کھولیں، سامان کارٹ میں ڈالیں اور "آرڈر لگائیں" دبائیں۔ دوائی کے لیے نسخے کی تصویر بھیجیں؛ فارمیسی قیمت بھیجتی ہے، آپ ہاں کریں تو آرڈر لگتا ہے۔')),
      (tx('How do I pay?', 'ادائیگی کیسے ہوگی؟'), tx('For now only cash at home: pay the rider when the items are in your hands.', 'ابھی صرف گھر پر کیش: سامان ہاتھ میں ملنے پر رائیڈر کو دیں۔')),
      (tx('What is the delivery code?', 'ڈیلیوری کوڈ کیا ہے؟'), tx('Each order has a 4-digit code. Give it to the rider only after checking the items and the packet.', 'آرڈر پر 4 ہندسوں کا کوڈ آتا ہے۔ سامان اور پیکٹ چیک کر کے ہی رائیڈر کو بتائیں۔')),
      (tx('Is my data safe?', 'میرا ڈیٹا محفوظ ہے؟'), tx('Shops and riders cannot see your number. SAB KUCH never asks for a code or password by phone or SMS.', 'دکان اور رائیڈر کو آپ کا نمبر نہیں دکھتا۔ SAB KUCH کبھی فون یا SMS پر کوڈ یا پاس ورڈ نہیں مانگتا۔')),
    ];
    return Scaffold(
      appBar: AppBar(title: Text(tx('Help', 'مدد')), actions: const [LangButton(compact: true)]),
      body: RefreshIndicator(
        onRefresh: () async {
          ref.invalidate(_contactProvider);
          ref.invalidate(_ticketsProvider);
        },
        child: ListView(padding: const EdgeInsets.fromLTRB(16, 0, 16, 24), children: [
          Card(
            child: ListTile(
              leading: const CircleAvatar(backgroundColor: Color(0xFFFFEDE8), child: Icon(Icons.person_outline, color: SkColors.brand)),
              title: Text(tx('My profile', 'میرا پروفائل'), style: TextStyle(fontWeight: FontWeight.w700)),
              subtitle: Text(phone),
              trailing: const Icon(Icons.chevron_right),
              onTap: () => context.push('/profile'),
            ),
          ),
          if (helpline != null && helpline.isNotEmpty)
            Card(
              child: ListTile(
                leading: const CircleAvatar(backgroundColor: Color(0xFFE6F4EA), child: Icon(Icons.call, color: SkColors.ok)),
                title: Text(tx('SAB KUCH helpline', 'SAB KUCH ہیلپ لائن'), style: TextStyle(fontWeight: FontWeight.w700)),
                subtitle: Text('$helpline${contact?['hours'] != null ? ' · ${contact!['hours']}' : ''}'),
                trailing: const Icon(Icons.chevron_right),
                onTap: () => _call(context, helpline),
              ),
            ),
          Card(
            child: ListTile(
              leading: const CircleAvatar(backgroundColor: Color(0xFFFFF4E0), child: Icon(Icons.report_outlined, color: Colors.orange)),
              title: Text(tx('Report a complaint or problem', 'شکایت یا مسئلہ بتائیں'), style: TextStyle(fontWeight: FontWeight.w700)),
              subtitle: Text(tx('If anything was wrong with an order, write here and the SAB KUCH team will answer', 'آرڈر میں کوئی کمی ہو تو یہاں لکھیں، SAB KUCH کی ٹیم جواب دے گی')),
              trailing: const Icon(Icons.chevron_right),
              onTap: () async {
                final done = await showModalBottomSheet<String>(
                  context: context,
                  isScrollControlled: true,
                  builder: (_) => const _ComplaintSheet(),
                );
                if (done != null && context.mounted) {
                  ref.invalidate(_ticketsProvider);
                  ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(tx('Complaint registered: $done', 'شکایت درج ہو گئی: $done'))));
                }
              },
            ),
          ),
          if (tickets.isNotEmpty) ...[
            Padding(
              padding: EdgeInsets.fromLTRB(4, 12, 4, 4),
              child: Text(tx('My complaints', 'میری شکایات'), style: TextStyle(fontWeight: FontWeight.w800, fontSize: 16)),
            ),
            for (final t in tickets.take(10))
              Card(
                child: ListTile(
                  dense: true,
                  title: Text('${(t as Map)['ticket_number']} · ${t['subject']}', maxLines: 1, overflow: TextOverflow.ellipsis),
                  subtitle: Text([
                    _statusWords[t['status']] ?? '${t['status']}',
                    if (t['order_number'] != null) tx("Order ${t['order_number']}", "آرڈر ${t['order_number']}"),
                    if (t['resolution'] != null && '${t['resolution']}'.isNotEmpty) tx("Answer: ${t['resolution']}", "جواب: ${t['resolution']}"),
                  ].join(' · ')),
                ),
              ),
          ],
          Padding(
            padding: EdgeInsets.fromLTRB(4, 12, 4, 4),
            child: Text(tx('Common questions', 'عام سوال'), style: TextStyle(fontWeight: FontWeight.w800, fontSize: 16)),
          ),
          for (final (q, a) in faq)
            Card(child: ExpansionTile(title: Text(q, style: const TextStyle(fontWeight: FontWeight.w600)), children: [
              Padding(padding: const EdgeInsets.fromLTRB(16, 0, 16, 14), child: Text(a)),
            ])),
          const SizedBox(height: 12),
          OutlinedButton.icon(
            icon: const Icon(Icons.logout),
            label: Text(tx('Log out', 'لاگ آؤٹ')),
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
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(tx('Number copied: $number', 'نمبر کاپی ہو گیا: $number'))));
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
      setState(() => _err = tx('Write a little about what happened.', 'تھوڑا سا لکھیں کہ کیا ہوا۔'));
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
          Text(tx('Complaint or problem', 'شکایت یا مسئلہ'), style: TextStyle(fontWeight: FontWeight.w800, fontSize: 18)),
          const SizedBox(height: 12),
          DropdownButtonFormField<String>(
            initialValue: _kind,
            isExpanded: true,
            decoration: InputDecoration(labelText: tx('What happened?', 'کیا ہوا؟')),
            items: [for (final k in _kinds) DropdownMenuItem(value: k.$1, child: Text(tx(k.$2, k.$3)))],
            onChanged: (v) => setState(() => _kind = v ?? _kind),
          ),
          const SizedBox(height: 10),
          TextField(
            controller: _order,
            inputFormatters: [LengthLimitingTextInputFormatter(30)],
            textCapitalization: TextCapitalization.characters,
            decoration: InputDecoration(labelText: tx('Order number (optional)', 'آرڈر نمبر (اختیاری)'), hintText: 'MUL-261215-00012'),
          ),
          const SizedBox(height: 10),
          TextField(
            controller: _text,
            maxLines: 4,
            maxLength: 1000,
            decoration: InputDecoration(labelText: tx('What is the problem? Write a little detail', 'کیا مسئلہ ہے؟ تھوڑا تفصیل سے لکھیں')),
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
                : Text(tx('Send', 'بھیج دیں')),
          ),
        ]),
      ),
    );
  }
}
