import 'package:flutter/material.dart';
import 'package:flutter_core/flutter_core.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import 'app/config.dart';
import 'app/providers.dart';
import 'app/router.dart';
import 'features/alerts/answer_bell_banner.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  SkMap.demoTiles = demoMode;
  useWebHostServer(); // before any provider reads the server address
  final container = ProviderContainer();
  await container.read(sessionProvider.notifier).restoreServer();
  await container.read(sessionProvider.notifier).restore();
  runApp(UncontrolledProviderScope(container: container, child: const App()));
}

class App extends ConsumerWidget {
  const App({super.key});
  @override
  Widget build(BuildContext context, WidgetRef ref) => MaterialApp.router(
        title: 'SAB KUCH',
        theme: skTheme(),
        routerConfig: ref.watch(routerProvider),
        debugShowCheckedModeBanner: false,
        // On a tablet or browser keep the phone-sized layout centred.
        builder: (context, child) => ColoredBox(
          color: const Color(0xFFE7E2EE),
          child: Center(
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 480),
              // The bell banner floats over every screen while a pharmacy's bill waits for a yes or no.
              child: Stack(children: [
                UpdateNotice(asset: 'SAB-KUCH-customer.apk', child: child),
                const AnswerBellBanner(),
              ]),
            ),
          ),
        ),
      );
}
