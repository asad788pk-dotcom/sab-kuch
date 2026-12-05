import 'package:flutter_core/flutter_core.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';

import '../features/addresses/domain/picked_address.dart';
import '../features/auth/data/auth_repository.dart';
import '../features/orders/data/orders_repository.dart';
import '../features/pharmacy_rx/data/fake_rx_repository.dart';
import '../features/pharmacy_rx/data/rx_repository.dart';
import 'config.dart';

/// Logged-in session. null = logged out.
class Session {
  const Session({required this.accessToken, required this.phone});
  final String accessToken;
  final String phone;
}

class SessionNotifier extends StateNotifier<Session?> {
  SessionNotifier(this._store) : super(null);
  final FlutterSecureStorage _store;

  Future<void> restore() async {
    final t = await _store.read(key: 'access');
    final p = await _store.read(key: 'phone');
    if (t != null && p != null) state = Session(accessToken: t, phone: p);
  }

  Future<void> signIn(String token, String phone) async {
    await _store.write(key: 'access', value: token);
    await _store.write(key: 'phone', value: phone);
    state = Session(accessToken: token, phone: phone);
  }

  Future<void> signOut() async {
    await _store.deleteAll();
    state = null;
  }
}

final sessionProvider = StateNotifierProvider<SessionNotifier, Session?>(
  (ref) => SessionNotifier(const FlutterSecureStorage()),
);

final apiClientProvider = Provider<ApiClient>((ref) => ApiClient(
      baseUrl: apiBase,
      tokenProvider: () async => ref.read(sessionProvider)?.accessToken,
    ));

final authRepositoryProvider = Provider<AuthRepository>((ref) =>
    demoMode ? FakeAuthRepository() : ApiAuthRepository(ref.watch(apiClientProvider)));

final rxRepositoryProvider = Provider<RxRepository>((ref) =>
    demoMode ? FakeRxRepository() : ApiRxRepository(ref.watch(apiClientProvider)));

/// Socket.IO connection for live updates (null when logged out or in demo mode).
final socketProvider = Provider<SocketClient?>((ref) {
  final s = ref.watch(sessionProvider);
  if (demoMode || s == null) return null;
  final c = SocketClient(apiBase)..connect(s.accessToken);
  ref.onDispose(() => c.socket?.dispose());
  return c;
});

final ordersRepositoryProvider = Provider<OrdersRepository>((ref) =>
    demoMode ? FakeOrdersRepository() : ApiOrdersRepository(ref.watch(apiClientProvider), ref.watch(socketProvider)));

/// Last delivery address the customer picked on the map (kept for the next order).
final deliveryAddressProvider = StateProvider<PickedAddress?>((ref) => demoMode
    ? const PickedAddress(point: multanCentre, text: 'House 12, Street 4, Gulgasht Colony, Multan')
    : null);
