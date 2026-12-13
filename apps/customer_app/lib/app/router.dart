import 'package:flutter/widgets.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../features/auth/presentation/login_screen.dart';
import '../features/home/presentation/home_screen.dart';
import '../features/addresses/domain/picked_address.dart';
import '../features/addresses/presentation/address_picker_screen.dart';
import '../features/orders/presentation/my_orders_screen.dart';
import '../features/orders/presentation/order_tracking_screen.dart';
import '../features/pharmacy_rx/domain/models.dart';
import '../features/pharmacy_rx/presentation/quotation_screen.dart';
import '../features/pharmacy_rx/presentation/rx_chat_screen.dart';
import '../features/pharmacy_rx/presentation/rx_status_screen.dart';
import '../features/pharmacy_rx/presentation/rx_upload_screen.dart';
import '../features/profile/presentation/register_screen.dart';
import '../features/help/help_screen.dart';
import '../features/market/presentation/booking_form_screen.dart';
import '../features/market/presentation/booking_screen.dart';
import '../features/market/presentation/business_screen.dart';
import '../features/market/presentation/module_screen.dart';
import '../features/market/presentation/search_screen.dart';
import 'providers.dart';

/// Rebuilds redirects whenever the session changes (login/logout).
class _SessionListenable extends ChangeNotifier {
  _SessionListenable(Ref ref) {
    ref.listen(sessionProvider, (_, __) => notifyListeners());
    ref.listen(meProvider, (_, __) => notifyListeners());
  }
}

final routerProvider = Provider<GoRouter>((ref) {
  final refresh = _SessionListenable(ref);
  return GoRouter(
    refreshListenable: refresh,
    redirect: (context, state) {
      final loggedIn = ref.read(sessionProvider) != null;
      final atLogin = state.matchedLocation == '/login';
      if (!loggedIn && !atLogin) return '/login';
      if (loggedIn && atLogin) return '/';
      // First login: the sign-up form comes before anything else.
      final me = ref.read(meProvider).valueOrNull;
      if (loggedIn && me != null && !me.isRegistered && state.matchedLocation != '/register' && state.matchedLocation != '/address') {
        return '/register';
      }
      return null;
    },
    routes: [
      GoRoute(path: '/login', builder: (_, __) => const LoginScreen()),
      GoRoute(path: '/', builder: (_, __) => const HomeScreen()),
      GoRoute(path: '/register', builder: (_, __) => const RegisterScreen()),
      GoRoute(path: '/profile', builder: (_, __) => const RegisterScreen()),
      GoRoute(
        path: '/rx/new',
        builder: (_, s) => RxUploadScreen(initialKind: RxKind.parse(s.uri.queryParameters['kind'] ?? 'prescription')),
      ),
      GoRoute(path: '/rx/:id', builder: (_, s) => RxStatusScreen(requestId: s.pathParameters['id']!)),
      GoRoute(path: '/quote', builder: (_, s) => QuotationScreen(quote: s.extra! as Quotation, requestId: s.uri.queryParameters['rx'])),
      GoRoute(
        path: '/rx/:id/chat/:storeId',
        builder: (_, s) => RxChatScreen(requestId: s.pathParameters['id']!, storeId: s.pathParameters['storeId']!, storeName: s.extra as String?),
      ),
      GoRoute(path: '/orders', builder: (_, __) => const MyOrdersScreen()),
      GoRoute(path: '/help', builder: (_, __) => const HelpScreen()),
      GoRoute(
        path: '/order/:id',
        builder: (_, s) => OrderTrackingScreen(orderId: s.pathParameters['id']!, justPlaced: s.uri.queryParameters['new'] == '1'),
      ),
      GoRoute(path: '/search', builder: (_, s) => SearchScreen(initial: s.uri.queryParameters['q'])),
      GoRoute(
        path: '/m/:slug',
        builder: (_, s) => ModuleScreen(slug: s.pathParameters['slug']!, categoryId: int.tryParse(s.uri.queryParameters['cat'] ?? '')),
      ),
      GoRoute(path: '/b/:id', builder: (_, s) => BusinessScreen(id: s.pathParameters['id']!, query: s.uri.queryParameters['q'])),
      GoRoute(
        path: '/book/:slug',
        builder: (_, s) => BookingFormScreen(
          slug: s.pathParameters['slug']!,
          categoryId: int.tryParse(s.uri.queryParameters['cat'] ?? ''),
          storeId: s.uri.queryParameters['store'],
        ),
      ),
      GoRoute(
        path: '/booking/:id',
        builder: (_, s) => BookingScreen(id: s.pathParameters['id']!, justBooked: s.uri.queryParameters['new'] == '1'),
      ),
      GoRoute(path: '/address', builder: (_, s) => AddressPickerScreen(initial: s.extra as PickedAddress?)),
    ],
  );
});
