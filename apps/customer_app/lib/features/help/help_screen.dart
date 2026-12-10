import 'package:flutter/material.dart';
import 'package:flutter_core/flutter_core.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../app/providers.dart';

/// "Madad" tab: profile, common questions, logout.
class HelpScreen extends ConsumerWidget {
  const HelpScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final phone = ref.watch(sessionProvider)?.phone ?? '';
    const faq = [
      ('Qeemat kab aati hai?', 'Nuskha bhejne ke baad qareeb ki pharmacies 3 minute mein qubool karti hain aur 10 minute mein qeemat bhejti hain.'),
      ('Payment kaise hogi?', 'Abhi sirf ghar par cash: dawai haath mein milne par rider ko dein.'),
      ('Delivery code kya hai?', 'Order par 4 hindson ka code aata hai. Dawai aur pack check kar ke hi rider ko batayein.'),
      ('Mera data mehfooz hai?', 'Pharmacy ko sirf nuskha aur pata dikhta hai, aap ka number nahi. SAB KUCH kabhi phone ya SMS par code nahi maangta.'),
    ];
    return Scaffold(
      appBar: AppBar(title: const Text('Madad')),
      body: ListView(padding: const EdgeInsets.fromLTRB(16, 0, 16, 24), children: [
        Card(
          child: ListTile(
            leading: const CircleAvatar(backgroundColor: Color(0xFFFFEDE8), child: Icon(Icons.person_outline, color: SkColors.brand)),
            title: const Text('Mera profile', style: TextStyle(fontWeight: FontWeight.w700)),
            subtitle: Text(phone),
            trailing: const Icon(Icons.chevron_right),
            onTap: () => context.push('/profile'),
          ),
        ),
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
    );
  }
}
