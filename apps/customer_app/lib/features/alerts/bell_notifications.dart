import 'package:flutter/foundation.dart';
import 'package:flutter_local_notifications/flutter_local_notifications.dart';

/// The phone's own notification for waiting bills (Android). Two channels:
///   ringing: shown while the app is in the background. "Insistent": Android itself repeats the bell until the
///            notification is opened or removed, also with the screen off.
///   quiet:   shown while the app is open (the app rings itself and shows the banner), so it only sits in the list.
/// On the web (iPhone Safari) there is no notification: the page rings and shows the banner while it is open.
class BellNotifications {
  BellNotifications._();
  static final instance = BellNotifications._();

  static const _id = 7101;
  static const _ringing = 'sk_bill_ringing';
  static const _quiet = 'sk_bill_quiet';
  static const _flagInsistent = 4; // android.app.Notification.FLAG_INSISTENT

  final _plugin = FlutterLocalNotificationsPlugin();
  bool _ready = false;
  bool _allowed = true;
  void Function(String payload)? onOpen;

  bool get supported => !kIsWeb && defaultTargetPlatform == TargetPlatform.android;

  /// False when the customer said no to notifications: the app then keeps ringing itself in the background.
  bool get allowed => supported && _ready && _allowed;

  Future<void> init() async {
    if (!supported || _ready) return;
    try {
      await _plugin.initialize(
        settings: const InitializationSettings(android: AndroidInitializationSettings('@mipmap/ic_launcher')),
        onDidReceiveNotificationResponse: (r) {
          final p = r.payload;
          if (p != null && p.isNotEmpty) onOpen?.call(p);
        },
      );
      final android = _plugin.resolvePlatformSpecificImplementation<AndroidFlutterLocalNotificationsPlugin>();
      await android?.createNotificationChannel(const AndroidNotificationChannel(
        _ringing,
        'Pharmacy ka bill (ghanti)',
        description: 'Pharmacy ka bill aaye to ghanti bajti rahe jab tak aap qubool ya rad na karein',
        importance: Importance.max,
        sound: RawResourceAndroidNotificationSound('sk_bell'),
        audioAttributesUsage: AudioAttributesUsage.notificationRingtone,
        enableVibration: true,
      ));
      await android?.createNotificationChannel(const AndroidNotificationChannel(
        _quiet,
        'Pharmacy ka bill',
        description: 'App khuli ho to bill ki khabar (ghanti app khud bajati hai)',
        importance: Importance.low,
        playSound: false,
        enableVibration: false,
      ));
      _ready = true;
      _allowed = await android?.areNotificationsEnabled() ?? true;
      // Opened by tapping the notification after the app had been closed in the meantime.
      final launch = await _plugin.getNotificationAppLaunchDetails();
      final p = launch?.notificationResponse?.payload;
      if (launch?.didNotificationLaunchApp == true && p != null && p.isNotEmpty) {
        Future<void>.delayed(const Duration(milliseconds: 800), () => onOpen?.call(p));
      }
    } catch (_) {
      _ready = false;
    }
  }

  /// Android 13+: asks once ("Allow SAB KUCH to send notifications?").
  Future<void> askPermission() async {
    if (!supported || !_ready) return;
    try {
      final android = _plugin.resolvePlatformSpecificImplementation<AndroidFlutterLocalNotificationsPlugin>();
      final ok = await android?.requestNotificationsPermission();
      _allowed = ok ?? await android?.areNotificationsEnabled() ?? true;
    } catch (_) {}
  }

  Future<void> show({required String title, required String body, required String payload, required bool ringing}) async {
    if (!supported || !_ready) return;
    try {
      await _plugin.show(
        id: _id,
        title: title,
        body: body,
        payload: payload,
        notificationDetails: NotificationDetails(
          android: ringing
              ? AndroidNotificationDetails(
                  _ringing,
                  'Pharmacy ka bill (ghanti)',
                  importance: Importance.max,
                  priority: Priority.max,
                  category: AndroidNotificationCategory.call,
                  visibility: NotificationVisibility.public,
                  sound: const RawResourceAndroidNotificationSound('sk_bell'),
                  audioAttributesUsage: AudioAttributesUsage.notificationRingtone,
                  ongoing: true,
                  autoCancel: true,
                  additionalFlags: Int32List.fromList(const [_flagInsistent]),
                  ticker: title,
                )
              : const AndroidNotificationDetails(
                  _quiet,
                  'Pharmacy ka bill',
                  importance: Importance.low,
                  priority: Priority.low,
                  playSound: false,
                  enableVibration: false,
                  onlyAlertOnce: true,
                  ongoing: true,
                  autoCancel: true,
                ),
        ),
      );
    } catch (_) {}
  }

  Future<void> cancel() async {
    if (!supported || !_ready) return;
    try {
      await _plugin.cancel(id: _id);
    } catch (_) {}
  }
}
