import 'package:flutter_core/flutter_core.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';

import '../features/delivery/data/rider_repository.dart';
import 'config.dart';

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

final sessionProvider = StateNotifierProvider<SessionNotifier, Session?>((ref) => SessionNotifier(const FlutterSecureStorage()));

final apiClientProvider = Provider<ApiClient>((ref) => ApiClient(
      baseUrl: apiBase,
      tokenProvider: () async => ref.read(sessionProvider)?.accessToken,
    ));

final socketProvider = Provider<SocketClient?>((ref) {
  final s = ref.watch(sessionProvider);
  if (demoMode || s == null) return null;
  final c = SocketClient(apiBase)..connect(s.accessToken);
  ref.onDispose(() => c.socket?.dispose());
  return c;
});

final riderRepositoryProvider = Provider<RiderRepository>((ref) =>
    demoMode ? FakeRiderRepository() : ApiRiderRepository(ref.watch(apiClientProvider), ref.watch(socketProvider)));
