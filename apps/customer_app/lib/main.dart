import 'package:flutter/material.dart';
import 'package:flutter_core/flutter_core.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import 'app/config.dart';
import 'app/providers.dart';
import 'app/router.dart';
import 'app/theme.dart';
import 'features/alerts/answer_bell_banner.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  SkMap.demoTiles = demoMode;
  useWebHostServer(); // before any provider reads the server address
  await loadAppLang(); // English unless the user picked Urdu on this device
  final container = ProviderContainer();
  await container.read(sessionProvider.notifier).restoreServer();
  await container.read(sessionProvider.notifier).restore();
  runApp(UncontrolledProviderScope(container: container, child: const App()));
}

class App extends ConsumerWidget {
  const App({super.key});
  @override
  Widget build(BuildContext context, WidgetRef ref) => MaterialApp.router(
        // Test tabs (...?tab=3 from the "Test accounts" page): the browser tab shows whose login it is.
        title: testTabName.isEmpty
            ? 'SAB KUCH'
            : 'Customer ${ref.watch(sessionProvider)?.phone ?? testTabName} · SAB KUCH',
        theme: skCustomerTheme(),
        routerConfig: ref.watch(routerProvider),
        debugShowCheckedModeBanner: false,
        // The app fills the whole screen: phone, tablet, laptop or desktop (see app/responsive.dart and web_shell.dart).
        // The bell banner floats over every screen while a pharmacy's bill waits for a yes or no.
        // LangDirection turns the whole app right-to-left when Urdu is picked.
        builder: (context, child) => LangDirection(
          child: Stack(children: [
            UpdateNotice(asset: 'SAB-KUCH-customer.apk', child: child ?? const SizedBox.shrink()),
            const AnswerBellBanner(),
          ]),
        ),
      );
}
