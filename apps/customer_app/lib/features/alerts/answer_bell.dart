import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';
import 'package:flutter_core/flutter_core.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../app/providers.dart';
import '../../app/router.dart';
import '../pharmacy_rx/domain/models.dart' show rupees;
import 'bell_notifications.dart';
import 'bell_sound.dart';
import 'waiting_answer.dart';

/// What the bell knows: bills waiting for the customer's answer, and which of them is open on screen right now.
@immutable
class AnswerBellState {
  const AnswerBellState({this.items = const [], this.viewing = const {}, this.foreground = true});
  final List<WaitingAnswer> items;
  final Set<String> viewing;
  final bool foreground;

  /// Bills that ring. A bill the customer is reading on screen is quiet; once they leave it (or leave the app)
  /// without answering, it rings again.
  List<WaitingAnswer> get ringing => [
        for (final i in items)
          if (!foreground || !viewing.contains(i.screenKey)) i
      ];

  AnswerBellState copyWith({List<WaitingAnswer>? items, Set<String>? viewing, bool? foreground}) =>
      AnswerBellState(items: items ?? this.items, viewing: viewing ?? this.viewing, foreground: foreground ?? this.foreground);
}

/// Rings when a pharmacy sends a bill (or changes one) and keeps ringing until the customer says yes or no,
/// or the bill's time runs out.
///
/// How it hears about a bill: the live connection to the server (instant) and, as a safety net, a check every
/// 4 seconds while a prescription or order is open (every 30 seconds otherwise).
/// How it rings:
///   app open:        the app's own bell every ~3 seconds + vibration + the banner at the bottom of the screen,
///                    and a quiet notification in the phone's list.
///   app in background (Android): a notification that Android itself keeps ringing until it is opened.
///   notifications not allowed, or the web app: the app's own bell keeps going for as long as the phone lets it run.
class AnswerBell extends StateNotifier<AnswerBellState> {
  AnswerBell(this._ref, {required bool active}) : super(const AnswerBellState()) {
    if (active) _start();
  }

  final Ref _ref;
  final _sound = BellSound();
  static const _events = ['rx.quotation_received', 'order.change_request', 'rx.status', 'order.status'];

  Timer? _poll, _ring;
  AppLifecycleListener? _life;
  dynamic _socket;
  bool _active = false, _loading = false, _again = false;
  int _open = 0;

  /// Which notification is up: '' none, else kind + the bills in it (so it is not re-posted every check).
  String _shown = '';

  void _start() {
    _active = true;
    _sound.prepare();
    final n = BellNotifications.instance;
    n.onOpen = _openPayload;
    unawaited(n.init().then((_) => n.askPermission()).then((_) => _sync()));
    _life = AppLifecycleListener(onStateChange: (s) {
      // "inactive" is the notification shade pulled down over the open app: still in front.
      final fg = s == AppLifecycleState.resumed || s == AppLifecycleState.inactive;
      if (fg == state.foreground) return;
      state = state.copyWith(foreground: fg);
      _sync();
      if (fg) refresh();
    });
    refresh();
  }

  void _onSocket(dynamic _) => refresh();

  /// The live connection (changes on login and when the access key is renewed).
  void attach(SocketClient? client) {
    if (!_active) return;
    final old = _socket;
    if (old != null) {
      for (final e in _events) {
        old.off(e, _onSocket);
      }
    }
    final s = client?.socket;
    _socket = s;
    if (s != null) {
      for (final e in _events) {
        s.on(e, _onSocket);
      }
    }
  }

  /// Ask the server now (after a live event, an answer, or coming back to the app).
  Future<void> refresh() async {
    if (!_active || !mounted) return;
    if (_loading) {
      _again = true;
      return;
    }
    _loading = true;
    try {
      final w = await _ref.read(rxRepositoryProvider).waiting();
      if (!mounted) return;
      _open = w.open;
      state = state.copyWith(items: w.items);
      _sync();
    } catch (_) {
      // Offline for a moment: keep ringing for what we know, try again at the next check.
    } finally {
      _loading = false;
      if (mounted) {
        _schedule();
        if (_again) {
          _again = false;
          unawaited(refresh());
        }
      }
    }
  }

  void _schedule() {
    _poll?.cancel();
    final busy = state.items.isNotEmpty || _open > 0;
    _poll = Timer(Duration(seconds: busy ? 4 : 30), refresh);
  }

  /// A screen that shows this bill opened (quiet while it is open) or closed.
  void view(String screenKey) {
    if (!_active || !mounted) return;
    state = state.copyWith(viewing: {...state.viewing, screenKey});
    _sync();
  }

  void unview(String screenKey) {
    if (!_active || !mounted) return;
    state = state.copyWith(viewing: {...state.viewing}..remove(screenKey));
    _sync();
    unawaited(refresh());
  }

  /// "Rad karein": no to this bill (a changed bill said no to cancels that order, as on the order screen).
  Future<void> reject(WaitingAnswer a) async {
    if (a.isChange) {
      await _ref.read(ordersRepositoryProvider).decideChange(a.orderId!, a.id, approve: false);
    } else {
      await _ref.read(rxRepositoryProvider).reject(a.id);
    }
    if (!mounted) return;
    state = state.copyWith(items: [
      for (final i in state.items)
        if (i.key != a.key) i
    ]);
    _sync();
    unawaited(refresh());
  }

  /// "Bill dekhein": straight to the bill (or the order with the changed bill).
  Future<void> open(WaitingAnswer a) async {
    final router = _ref.read(routerProvider);
    if (a.isChange) {
      router.push('/order/${a.orderId}');
      return;
    }
    try {
      final rx = await _ref.read(rxRepositoryProvider).get(a.requestId!);
      for (final q in rx.quotations) {
        if (q.id == a.id) {
          router.push('/quote?rx=${a.requestId}', extra: q);
          return;
        }
      }
    } catch (_) {}
    router.push('/rx/${a.requestId}');
  }

  /// The notification was tapped.
  void _openPayload(String p) {
    if (!mounted) return;
    final parts = p.split(':');
    if (parts.length >= 2 && parts[0] == 'order') {
      _ref.read(routerProvider).push('/order/${parts[1]}');
    } else if (parts.length >= 3 && parts[0] == 'rx') {
      final match = state.items.where((i) => !i.isChange && i.id == parts[2]);
      if (match.isNotEmpty) {
        unawaited(open(match.first));
      } else {
        _ref.read(routerProvider).push('/rx/${parts[1]}');
      }
    }
  }

  void _sync() {
    if (!mounted) return;
    final s = state;
    final ringing = s.ringing;
    final n = BellNotifications.instance;

    // The phone's notification.
    if (s.items.isEmpty) {
      if (_shown.isNotEmpty) unawaited(n.cancel());
      _shown = '';
    } else {
      final systemRings = !s.foreground && ringing.isNotEmpty && n.allowed;
      final sig = '${systemRings ? 'ring' : 'quiet'}:${s.items.map((i) => i.key).join(',')}';
      if (sig != _shown) {
        _shown = sig;
        final first = ringing.isNotEmpty ? ringing.first : s.items.first;
        unawaited(n.show(title: _title(s.items), body: _body(s.items), payload: first.payload, ringing: systemRings));
      }
    }

    // The app's own bell: while open, or in the background when the phone's notification cannot ring.
    final selfRings = ringing.isNotEmpty && (s.foreground || !n.allowed);
    if (selfRings) {
      if (_ring == null) {
        _ringOnce();
        _ring = Timer.periodic(const Duration(milliseconds: 2800), (_) => _ringOnce());
      }
    } else if (_ring != null) {
      _ring!.cancel();
      _ring = null;
      unawaited(_sound.stop());
    }
  }

  void _ringOnce() {
    unawaited(_sound.ring());
    if (state.foreground && !kIsWeb) HapticFeedback.vibrate();
  }

  static String _title(List<WaitingAnswer> items) {
    if (items.length > 1) return tx('${items.length} bills are waiting for your answer', '${items.length} بل آپ کے جواب کا انتظار کر رہے ہیں');
    return items.first.isChange ? tx('The pharmacy changed the bill', 'فارمیسی نے بل بدلا ہے') : tx('The pharmacy sent a bill', 'فارمیسی نے بل بھیجا ہے');
  }

  static String _body(List<WaitingAnswer> items) {
    if (items.length == 1) {
      final a = items.first;
      return tx('${a.storeName}: ${rupees(a.total)}. Open it to accept or reject.', '${a.storeName}: ${rupees(a.total)}۔ کھول کر قبول یا رد کریں۔');
    }
    return items.map((a) => '${a.storeName} ${rupees(a.total)}').join(' · ');
  }

  @override
  void dispose() {
    _poll?.cancel();
    _ring?.cancel();
    _life?.dispose();
    attach(null);
    _sound.dispose();
    if (_active) {
      unawaited(BellNotifications.instance.cancel());
      if (BellNotifications.instance.onOpen == _openPayload) BellNotifications.instance.onOpen = null;
    }
    _active = false;
    super.dispose();
  }
}

/// One bell per login: made when the customer logs in, removed (and silenced) on logout.
final answerBellProvider = StateNotifierProvider<AnswerBell, AnswerBellState>((ref) {
  final loggedIn = ref.watch(sessionProvider.select((s) => s != null));
  final bell = AnswerBell(ref, active: loggedIn);
  if (loggedIn) {
    bell.attach(ref.read(socketProvider));
    ref.listen<SocketClient?>(socketProvider, (_, s) => bell.attach(s));
  }
  return bell;
});
