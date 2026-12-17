import 'package:flutter/material.dart';
import 'package:flutter_core/flutter_core.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import 'app/config.dart';
import 'app/providers.dart';
import 'app/router.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  SkMap.demoTiles = demoMode;
  useWebHostServer(); // before any provider reads the server address
  await loadAppLang(); // English unless the rider picked Urdu on this phone
  final container = ProviderContainer();
  await container.read(sessionProvider.notifier).restoreServer();
  await container.read(sessionProvider.notifier).restore();
  runApp(UncontrolledProviderScope(container: container, child: const RiderApp()));
}

class RiderApp extends ConsumerWidget {
  const RiderApp({super.key});
  @override
  Widget build(BuildContext context, WidgetRef ref) => MaterialApp.router(
        // Test tabs (...?tab=3 from the "Test accounts" page): the browser tab shows whose login it is.
        title: testTabName.isEmpty
            ? 'SAB KUCH Rider'
            : 'Rider ${ref.watch(sessionProvider)?.phone ?? testTabName} · SAB KUCH',
        theme: skTheme(),
        routerConfig: ref.watch(routerProvider),
        debugShowCheckedModeBanner: false,
        // LangDirection turns the whole app right-to-left when Urdu is picked.
        builder: (context, child) => LangDirection(child: ColoredBox(
          color: const Color(0xFFE7E2EE),
          child: Center(
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 480),
              child: UpdateNotice(asset: 'SAB-KUCH-rider.apk', child: child),
            ),
          ),
        )),
      );
}
