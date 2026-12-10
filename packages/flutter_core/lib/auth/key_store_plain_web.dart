import 'package:web/web.dart' as web;

// Browser without WebCrypto (http page that is not localhost): keep the keys in localStorage.
final bool needed = !web.window.isSecureContext;
const _prefix = 'sk.';
String? read(String key) => web.window.localStorage.getItem('$_prefix$key');
void write(String key, String value) => web.window.localStorage.setItem('$_prefix$key', value);
void delete(String key) => web.window.localStorage.removeItem('$_prefix$key');
