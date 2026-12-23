import 'package:flutter/widgets.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../features/auth/presentation/login_screen.dart';
import '../features/delivery/presentation/delivery_screen.dart';
import '../features/ledger/ledger_screen.dart';
import '../features/money/money_screen.dart';
import '../features/shift/presentation/shift_screen.dart';
import '../features/signup/rider_signup.dart';
import 'providers.dart';

class _SessionListenable extends ChangeNotifier {
  _SessionListenable(Ref ref) {
    ref.listen(sessionProvider, (_, __) => notifyListeners());
    ref.listen(riderKycProvider, (_, __) => notifyListeners());
  }
}

final routerProvider = Provider<GoRouter>((ref) => GoRouter(
      refreshListenable: _SessionListenable(ref),
      redirect: (_, s) {
        final inn = ref.read(sessionProvider) != null;
        if (!inn && s.matchedLocation != '/login') return '/login';
        if (inn && s.matchedLocation == '/login') return '/';
        // Not an approved rider yet: sign-up form / waiting screen until the admin approves.
        final kyc = ref.read(riderKycProvider).valueOrNull;
        if (inn && kyc != null) {
          final approved = kyc.status == KycStatus.approved;
          if (!approved && s.matchedLocation != '/signup') return '/signup';
          if (approved && s.matchedLocation == '/signup') return '/';
        }
        return null;
      },
      routes: [
        GoRoute(path: '/login', builder: (_, __) => const LoginScreen()),
        GoRoute(path: '/', builder: (_, __) => const ShiftScreen()),
        GoRoute(path: '/ledger', builder: (_, __) => const LedgerScreen()),
        GoRoute(path: '/money', builder: (_, s) => MoneyScreen(openForm: s.uri.queryParameters['add'] == '1')),
        GoRoute(path: '/signup', builder: (_, __) => const RiderSignupScreen()),
        GoRoute(path: '/job/:id', builder: (_, s) => DeliveryScreen(jobId: s.pathParameters['id']!)),
      ],
    ));
