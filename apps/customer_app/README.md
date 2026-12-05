# SAB KUCH customer app (Flutter)

Built so far (Step 1): login with SMS code, home, prescription upload (1-5 photos),
live status (AI reading, sent to pharmacies), pharmacy quotations, accept + payment, order placed.

    flutter pub get
    flutter run --dart-define=DEMO=true                          # no server needed, fake data
    flutter run --dart-define=API_BASE=http://10.0.2.2:3000      # Android emulator -> local API
    flutter test

Not yet: map/address picker (drop-off is Multan centre for now), socket push (screen polls every 4s),
live order tracking, push notifications.
