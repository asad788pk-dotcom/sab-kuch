import 'package:flutter_core/flutter_core.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';

import '../features/addresses/domain/picked_address.dart';
import '../features/auth/data/auth_repository.dart';
import '../features/orders/data/orders_repository.dart';
import '../features/pharmacy_rx/data/fake_rx_repository.dart';
import '../features/profile/data/profile_repository.dart';
import '../features/pharmacy_rx/data/rx_repository.dart';
import 'config.dart';

/// Logged-in session. null = logged out.
class Session {
  const Session({required this.accessToken, required this.phone, this.refreshToken});
  final String accessToken;
  final String phone;
  final String? refreshToken;
}

class SessionNotifier extends StateNotifier<Session?> {
  SessionNotifier(this._store) : super(null);
  final FlutterSecureStorage _store;

  Future<void> restore() async {
    final t = await _store.read(key: 'access');
    final p = await _store.read(key: 'phone');
    final r = await _store.read(key: 'refresh');
    if (t != null && p != null) state = Session(accessToken: t, phone: p, refreshToken: r);
  }

  Future<void> signIn(String token, String phone, {String? refreshToken}) async {
    await _store.write(key: 'access', value: token);
    await _store.write(key: 'phone', value: phone);
    if (refreshToken != null) await _store.write(key: 'refresh', value: refreshToken);
    state = Session(accessToken: token, phone: phone, refreshToken: refreshToken);
  }

  Future<String?>? _refreshing;

  /// New access token from the stored refresh token (one call at a time). Logs out when that fails.
  Future<String?> refresh() => _refreshing ??= _doRefresh().whenComplete(() => _refreshing = null);

  Future<String?> _doRefresh() async {
    final s = state;
    final rt = s?.refreshToken;
    if (s == null || rt == null) {
      if (s != null) await signOut();
      return null;
    }
    final t = await refreshTokens(apiBase, rt);
    if (t == null) {
      await signOut();
      return null;
    }
    await signIn(t.access, s.phone, refreshToken: t.refresh);
    return t.access;
  }

  Future<void> signOut() async {
    for (final k in ['access', 'phone', 'refresh']) {
      await _store.delete(key: k);
    }
    state = null;
  }

  /// ASK_SERVER builds: the server address typed on the login screen, kept across restarts.
  Future<void> restoreServer() async {
    final s = await _store.read(key: 'server');
    if (askServer && s != null && s.isNotEmpty) {
      apiBase = s;
      serverChosen = true;
    }
  }

  Future<void> saveServer(String s) async {
    apiBase = normaliseServer(s);
    serverChosen = true;
    await _store.write(key: 'server', value: apiBase);
  }
}

final sessionProvider = StateNotifierProvider<SessionNotifier, Session?>(
  (ref) => SessionNotifier(const FlutterSecureStorage()),
);

final apiClientProvider = Provider<ApiClient>((ref) => ApiClient(
      baseUrl: apiBase,
      tokenProvider: () async => ref.read(sessionProvider)?.accessToken,
      onUnauthorized: demoMode ? null : () => ref.read(sessionProvider.notifier).refresh(),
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

final profileRepositoryProvider = Provider<ProfileRepository>((ref) =>
    demoMode ? FakeProfileRepository() : ApiProfileRepository(ref.watch(apiClientProvider)));

/// GET /me for the logged-in customer (refetched after login/logout; replaced directly after the profile is saved,
/// so the router sees "registered" at once instead of the stale value during a refetch).
class MeNotifier extends AsyncNotifier<Me?> {
  @override
  Future<Me?> build() async {
    if (ref.watch(sessionProvider) == null) return null;
    return ref.watch(profileRepositoryProvider).me();
  }

  void set(Me me) => state = AsyncData(me);
}

final meProvider = AsyncNotifierProvider<MeNotifier, Me?>(MeNotifier.new);
