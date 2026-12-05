# SAB KUCH rider app (Flutter)

Login (SMS code, rider accounts only) -> online switch (shares GPS over the socket) ->
incoming offer with 30 s countdown -> pharmacy pickup -> customer's 4-digit OTP -> delivered.
Home also shows earnings and cash in hand against the COD limit.

    flutter pub get
    flutter run --dart-define=DEMO=true                          # fake offers, OTP is 4817
    flutter run --dart-define=API_BASE=http://10.0.2.2:4000      # Android emulator -> local API
    flutter test

Not yet: background location when the app is closed (needs a foreground service), turn-by-turn navigation
(open Google Maps from the job), cash deposit form.
