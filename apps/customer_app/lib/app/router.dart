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
import '../features/market/presentation/cart_screen.dart';
import '../features/market/presentation/group_order_screen.dart';
import '../features/market/presentation/module_screen.dart';
import '../features/market/presentation/search_screen.dart';
import 'providers.dart';
import 'responsive.dart';
import 'web_shell.dart';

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
      // Login stands alone (no top bar before signing in).
      GoRoute(path: '/login', builder: (_, __) => const FormPage(maxWidth: 520, child: LoginScreen())),
      // Every other page sits under one shell: on a laptop it adds the store-style top bar, which stays put while
      // the page under it changes. Shop pages (home, search, a business type, a shop) use the whole width;
      // forms and order pages are a centred sheet ([FormPage]).
      ShellRoute(
        builder: (_, s, child) => WebShell(location: s.uri.path, child: child),
        routes: [
          GoRoute(path: '/', builder: (_, __) => const HomeScreen()),
          GoRoute(path: '/register', builder: (_, __) => const FormPage(child: RegisterScreen())),
          GoRoute(path: '/profile', builder: (_, __) => const FormPage(child: RegisterScreen())),
          GoRoute(
            path: '/rx/new',
            builder: (_, s) => FormPage(child: RxUploadScreen(initialKind: RxKind.parse(s.uri.queryParameters['kind'] ?? 'prescription'))),
          ),
          GoRoute(path: '/rx/:id', builder: (_, s) => FormPage(child: RxStatusScreen(requestId: s.pathParameters['id']!))),
          GoRoute(
            path: '/quote',
            builder: (_, s) => FormPage(child: QuotationScreen(quote: s.extra! as Quotation, requestId: s.uri.queryParameters['rx'])),
          ),
          GoRoute(
            path: '/rx/:id/chat/:storeId',
            builder: (_, s) => FormPage(
                child: RxChatScreen(requestId: s.pathParameters['id']!, storeId: s.pathParameters['storeId']!, storeName: s.extra as String?)),
          ),
          GoRoute(path: '/orders', builder: (_, __) => const FormPage(maxWidth: 900, child: MyOrdersScreen())),
          GoRoute(path: '/cart', builder: (_, __) => const FormPage(maxWidth: 760, child: CartScreen())),
          GoRoute(
            path: '/group/:id',
            builder: (_, s) => FormPage(
                maxWidth: 900, child: GroupOrderScreen(id: s.pathParameters['id']!, justPlaced: s.uri.queryParameters['new'] == '1')),
          ),
          GoRoute(path: '/help', builder: (_, __) => const FormPage(child: HelpScreen())),
          GoRoute(
            path: '/order/:id',
            builder: (_, s) => FormPage(
                maxWidth: 900,
                child: OrderTrackingScreen(orderId: s.pathParameters['id']!, justPlaced: s.uri.queryParameters['new'] == '1')),
          ),
          GoRoute(path: '/search', builder: (_, s) => SearchScreen(initial: s.uri.queryParameters['q'])),
          GoRoute(
            path: '/m/:slug',
            builder: (_, s) => ModuleScreen(slug: s.pathParameters['slug']!, categoryId: int.tryParse(s.uri.queryParameters['cat'] ?? '')),
          ),
          GoRoute(path: '/b/:id', builder: (_, s) => BusinessScreen(id: s.pathParameters['id']!, query: s.uri.queryParameters['q'])),
          GoRoute(
            path: '/book/:slug',
            builder: (_, s) => FormPage(
              child: BookingFormScreen(
                slug: s.pathParameters['slug']!,
                categoryId: int.tryParse(s.uri.queryParameters['cat'] ?? ''),
                storeId: s.uri.queryParameters['store'],
              ),
            ),
          ),
          GoRoute(
            path: '/booking/:id',
            builder: (_, s) => FormPage(child: BookingScreen(id: s.pathParameters['id']!, justBooked: s.uri.queryParameters['new'] == '1')),
          ),
          GoRoute(
            path: '/address',
            builder: (_, s) => FormPage(maxWidth: 1000, child: AddressPickerScreen(initial: s.extra as PickedAddress?)),
          ),
        ],
      ),
    ],
  );
});
