import 'dart:async';

import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import '../i18n/lang.dart';

/// Result of POST /auth/otp/request.
/// [usesPassword]: the server logs in with mobile number + password (no SMS), so ask for the password next.
class OtpSent {
  const OtpSent(this.phone, {this.resendAfterSec = 60, this.usesPassword = false});
  final String phone;
  final int resendAfterSec;
  final bool usesPassword;

  factory OtpSent.fromJson(Map data) => OtpSent(data['phone'] as String,
      resendAfterSec: (data['resendAfterSec'] as num?)?.toInt() ?? 60,
      usesPassword: data['method'] == 'password');
}

/// Seconds the server asked us to wait (429 retryAfterSec), if this error is a "too many codes" refusal.
int? retryAfterSec(Object e) {
  if (e is DioException && e.response?.statusCode == 429) {
    final d = e.response?.data;
    if (d is Map && d['retryAfterSec'] is num) return (d['retryAfterSec'] as num).toInt();
  }
  return null;
}

/// "Code dobara bhejein (0:45)": disabled with a countdown, then tappable.
class ResendCodeButton extends StatefulWidget {
  const ResendCodeButton({super.key, required this.waitSec, required this.onResend, this.color});
  final int waitSec;
  final Future<void> Function() onResend;
  final Color? color;
  @override
  State<ResendCodeButton> createState() => _ResendCodeButtonState();
}

class _ResendCodeButtonState extends State<ResendCodeButton> {
  late int _left = widget.waitSec;
  Timer? _t;

  @override
  void initState() {
    super.initState();
    _start(widget.waitSec);
  }

  @override
  void didUpdateWidget(ResendCodeButton old) {
    super.didUpdateWidget(old);
    if (old.waitSec != widget.waitSec) _start(widget.waitSec);
  }

  void _start(int sec) {
    _t?.cancel();
    setState(() => _left = sec);
    if (sec <= 0) return;
    _t = Timer.periodic(const Duration(seconds: 1), (t) {
      if (!mounted) return t.cancel();
      setState(() => _left--);
      if (_left <= 0) t.cancel();
    });
  }

  @override
  void dispose() {
    _t?.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final mm = _left ~/ 60, ss = (_left % 60).toString().padLeft(2, '0');
    return TextButton(
      style: TextButton.styleFrom(foregroundColor: widget.color),
      onPressed: _left > 0 ? null : widget.onResend,
      child: Text(_left > 0 ? tx('Resend code ($mm:$ss)', 'کوڈ دوبارہ بھیجیں ($mm:$ss)') : tx('Resend code', 'کوڈ دوبارہ بھیجیں')),
    );
  }
}
