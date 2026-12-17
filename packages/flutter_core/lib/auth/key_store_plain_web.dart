import 'package:web/web.dart' as web;

// Browser without WebCrypto (http page that is not localhost): keep the keys in localStorage.
final bool needed = !web.window.isSecureContext;
const _prefix = 'sk.';
String? read(String key) => web.window.localStorage.getItem('$_prefix$key');
void write(String key, String value) => web.window.localStorage.setItem('$_prefix$key', value);
void delete(String key) => web.window.localStorage.removeItem('$_prefix$key');

// Testing several people on one computer (local-test "Test accounts" page): a page opened as ...?tab=3 keeps its
// own login in this browser tab, apart from the other tabs. Kept in sessionStorage, so a reload keeps it.
final String tab = _tab();
String _tab() {
  try {
    final q = Uri.base.queryParameters['tab'];
    final s = web.window.sessionStorage;
    if (q != null && RegExp(r'^[0-9a-z]{1,8}$').hasMatch(q)) {
      s.setItem('sk.tab', q);
      return q;
    }
    return s.getItem('sk.tab') ?? '';
  } catch (_) {
    return '';
  }
}

// ...?test=03000001003 : fill that number and log in by itself, once per tab (not again after logging out).
String? takeTestPhone() {
  try {
    final q = Uri.base.queryParameters['test'];
    final s = web.window.sessionStorage;
    if (q == null || !RegExp(r'^03\d{9}$').hasMatch(q) || s.getItem('sk.test.$q') == '1') return null;
    s.setItem('sk.test.$q', '1');
    return q;
  } catch (_) {
    return null;
  }
}
