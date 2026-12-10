import 'package:flutter_secure_storage/flutter_secure_storage.dart';

import 'key_store_plain_stub.dart' if (dart.library.js_interop) 'key_store_plain_web.dart' as plain;

/// Where the apps keep the login tokens and the chosen server address.
///
/// Phones: the system keystore (FlutterSecureStorage). Web: the same, except on a page opened over plain
/// http from another device (home Wi-Fi test, http://192.168.1.5:8090/customer/). Browsers only give
/// WebCrypto to https and localhost pages, so FlutterSecureStorage fails there ("Null check operator used
/// on a null value") and nobody could log in. That case uses the page's localStorage instead.
class SkKeyStore {
  const SkKeyStore();
  static const _secure = FlutterSecureStorage();

  Future<String?> read({required String key}) async => plain.needed ? plain.read(key) : _secure.read(key: key);

  Future<void> write({required String key, required String value}) async =>
      plain.needed ? plain.write(key, value) : _secure.write(key: key, value: value);

  Future<void> delete({required String key}) async => plain.needed ? plain.delete(key) : _secure.delete(key: key);
}
