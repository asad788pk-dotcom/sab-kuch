# partner_app

SAB KUCH Partner: the partner panel (apps/vendor-panel) as an Android app for shops, pharmacies and service providers.
It opens the panel link typed once on the phone (or finds it from the test server's `/links.json`), so the login,
orders, catalog and accounts are the same as on a computer. Camera / gallery / file uploads, location, printable bills
(opened in the phone's browser) and CSV sheets (Android share menu) are handled by the app; the panel talks to it
through the `SKApp` JavaScript channel (apps/vendor-panel/src/lib/app-bridge.ts).

Built by `.github/workflows/phone-test-apks.yml`; newest APK:
https://github.com/asad788pk-dotcom/sab-kuch/releases/latest/download/SAB-KUCH-partner.apk
