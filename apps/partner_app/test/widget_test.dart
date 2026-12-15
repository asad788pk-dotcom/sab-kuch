import 'package:flutter_test/flutter_test.dart';
import 'package:partner_app/link.dart';

void main() {
  test('panel link: typed in any common form', () {
    expect(normaliseLink('abc-def.trycloudflare.com'), 'https://abc-def.trycloudflare.com');
    expect(normaliseLink(' https://abc.trycloudflare.com/start/ '), 'https://abc.trycloudflare.com');
    expect(normaliseLink('pharmacy.sabkuch.pk/login/'), 'https://pharmacy.sabkuch.pk');
    expect(normaliseLink('192.168.1.5:3001'), 'http://192.168.1.5:3001');
    expect(normaliseLink(''), isNull);
    expect(normaliseLink('hello'), isNull);
  });

  test('only panel pages stay inside the app', () {
    final home = Uri.parse('https://abc.trycloudflare.com');
    expect(isPanelPage(Uri.parse('https://abc.trycloudflare.com/catalog/'), home), isTrue);
    expect(isPanelPage(Uri.parse('https://www.google.com/maps?q=30,71'), home), isFalse);
    expect(isPanelPage(Uri.parse('https://abc.trycloudflare.com.evil.pk/'), home), isFalse);
    expect(isPanelPage(Uri.parse('tel:03001234567'), home), isFalse);
  });

  test('sheet names are made safe', () {
    expect(safeFileName('hisaab_2026-12-01_2026-12-15.csv'), 'hisaab_2026-12-01_2026-12-15.csv');
    expect(safeFileName('../../etc/passwd'), 'sheet.csv');
    expect(safeFileName('a b/c.csv'), 'a_b_c.csv');
  });
}
