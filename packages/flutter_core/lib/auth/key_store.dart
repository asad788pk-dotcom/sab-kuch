import 'package:flutter_secure_storage/flutter_secure_storage.dart';

import 'key_store_plain_stub.dart' if (dart.library.js_interop) 'key_store_plain_web.dart' as plain;

/// Where the apps keep the login tokens and the chosen server address.
///
/// Phones: the system keystore (FlutterSecureStorage). Web: the same, except on a page opened over plain
/// http from another device (home Wi-Fi test, http://192.168.1.5:8090/customer/). Browsers only give
/// WebCrypto to https and localhost pages, so FlutterSecureStorage fails there ("Null check operator used
/// on a null value") and nobody could log in. That case uses the page's localStorage instead.
///
/// Test pages only: a browser tab opened as ...?tab=3 keeps its own login (the access, refresh and phone keys get
/// the tab's name in front), so five customers or five riders can be open side by side in one browser.
class SkKeyStore {
  const SkKeyStore();
  static const _secure = FlutterSecureStorage();
  static const _perTab = {'access', 'refresh', 'phone'};

  static String _k(String key) => plain.tab.isNotEmpty && _perTab.contains(key) ? 'tab${plain.tab}.$key' : key;

  Future<String?> read({required String key}) async =>
      plain.needed ? plain.read(_k(key)) : _secure.read(key: _k(key));

  Future<void> write({required String key, required String value}) async =>
      plain.needed ? plain.write(_k(key), value) : _secure.write(key: _k(key), value: value);

  Future<void> delete({required String key}) async =>
      plain.needed ? plain.delete(_k(key)) : _secure.delete(key: _k(key));
}

/// The browser tab's own name from ...?tab=3 ('' = the normal shared login). Shown on the screen while testing.
String get testTabName => plain.tab;

/// Test pages only: the number from ...?test=03000001003, once per tab (null on phones and after first use).
String? takeTestLaunchPhone() => plain.takeTestPhone();
