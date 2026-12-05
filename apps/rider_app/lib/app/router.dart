import 'package:flutter/widgets.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../features/auth/presentation/login_screen.dart';
import '../features/delivery/presentation/delivery_screen.dart';
import '../features/shift/presentation/shift_screen.dart';
import 'providers.dart';

class _SessionListenable extends ChangeNotifier {
  _SessionListenable(Ref ref) {
    ref.listen(sessionProvider, (_, __) => notifyListeners());
  }
}

final routerProvider = Provider<GoRouter>((ref) => GoRouter(
      refreshListenable: _SessionListenable(ref),
      redirect: (_, s) {
        final inn = ref.read(sessionProvider) != null;
        if (!inn && s.matchedLocation != '/login') return '/login';
        if (inn && s.matchedLocation == '/login') return '/';
        return null;
      },
      routes: [
        GoRoute(path: '/login', builder: (_, __) => const LoginScreen()),
        GoRoute(path: '/', builder: (_, __) => const ShiftScreen()),
        GoRoute(path: '/job/:id', builder: (_, s) => DeliveryScreen(jobId: s.pathParameters['id']!)),
      ],
    ));
