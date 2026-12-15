import 'package:flutter_core/flutter_core.dart';

/// One saved delivery address (GET /me -> addresses).
class SavedAddress {
  SavedAddress.fromJson(Map<String, dynamic> j)
      : id = j['id'] as String,
        label = j['label'] as String? ?? 'Ghar',
        line = j['address_line'] as String? ?? '',
        landmark = j['landmark'] as String?,
        lat = (j['lat'] as num).toDouble(),
        lng = (j['lng'] as num).toDouble(),
        isDefault = j['is_default'] == true;
  final String id, label, line;
  final String? landmark;
  final double lat, lng;
  final bool isDefault;

  /// What the rider reads: house/street + landmark.
  String get text => landmark == null || landmark!.isEmpty ? line : '$line ($landmark)';
}

/// Refund / payout account as the app gets it: number masked (•••• 1234).
class BankInfo {
  BankInfo.fromJson(Map<String, dynamic> j)
      : method = j['method'] as String? ?? 'bank',
        bankName = j['bank_name'] as String?,
        title = j['account_title'] as String? ?? '',
        masked = j['number_masked'] as String? ?? '',
        checked = j['checked'] == true;
  final String method, title, masked;
  final String? bankName;
  final bool checked;
}

/// Extra details of the full form. All optional for a customer (CNIC only when the server asks for it).
typedef ProfileExtra = ({
  String? fatherName,
  String? cnic,
  String? cnicExpiry,
  String? altPhone,
  String? whatsappPhone,
  ({String method, String? bankName, String title, String number})? bank,
});

/// GET /me: who is logged in and whether the sign-up form was filled.
class Me {
  Me.fromJson(Map<String, dynamic> j)
      : phone = j['phone'] as String? ?? '',
        fullName = j['full_name'] as String?,
        email = j['email'] as String?,
        gender = j['gender'] as String?,
        fatherName = j['father_name'] as String?,
        cnicMasked = j['cnic'] as String?,
        hasCnic = j['has_cnic'] == true,
        cnicRequired = j['cnic_required'] == true,
        altPhone = j['alt_phone'] as String?,
        whatsappPhone = j['whatsapp_phone'] as String?,
        bank = j['bank'] is Map ? BankInfo.fromJson(Map<String, dynamic>.from(j['bank'] as Map)) : null,
        isRegistered = j['is_registered'] == true,
        addresses = [for (final a in (j['addresses'] as List? ?? const [])) SavedAddress.fromJson(Map<String, dynamic>.from(a as Map))];
  final String phone;
  final String? fullName, email, gender, fatherName, altPhone, whatsappPhone;
  /// 36302-*******-1: never sent back as the CNIC.
  final String? cnicMasked;
  final bool hasCnic, cnicRequired;
  final BankInfo? bank;
  final bool isRegistered;
  final List<SavedAddress> addresses;

  SavedAddress? get defaultAddress => addresses.isEmpty ? null : addresses.first;
  String get firstName => (fullName ?? '').split(' ').first;
}

abstract class ProfileRepository {
  Future<Me> me();

  /// PUT /me/profile. [address] becomes the default delivery address.
  Future<Me> save({
    required String fullName,
    String? email,
    String? gender,
    ({String line, String? landmark, double lat, double lng})? address,
    ProfileExtra? extra,
  });
}

/// "+923001234567" -> "03001234567" for the form fields.
String localPhone(String? p) => p == null ? '' : p.startsWith('+92') ? '0${p.substring(3)}' : p;

Map<String, dynamic> _extraJson(ProfileExtra? x) {
  if (x == null) return const {};
  String? v(String? s) => s == null || s.trim().isEmpty ? null : s.trim();
  return {
    if (v(x.fatherName) != null) 'fatherName': v(x.fatherName),
    if (v(x.cnic) != null) 'cnic': v(x.cnic),
    if (v(x.cnicExpiry) != null) 'cnicExpiry': v(x.cnicExpiry),
    if (v(x.altPhone) != null) 'altPhone': v(x.altPhone),
    if (v(x.whatsappPhone) != null) 'whatsappPhone': v(x.whatsappPhone),
    if (x.bank != null && x.bank!.number.trim().isNotEmpty) ...{
      'bankMethod': x.bank!.method,
      if (v(x.bank!.bankName) != null) 'bankName': v(x.bank!.bankName),
      'accountTitle': x.bank!.title.trim(),
      'accountNumber': x.bank!.number.trim(),
    },
  };
}

class ApiProfileRepository implements ProfileRepository {
  ApiProfileRepository(this._api);
  final ApiClient _api;

  @override
  Future<Me> me() async => Me.fromJson(Map<String, dynamic>.from((await _api.dio.get('/me')).data as Map));

  @override
  Future<Me> save({required String fullName, String? email, String? gender, ({String line, String? landmark, double lat, double lng})? address, ProfileExtra? extra}) async {
    final r = await _api.dio.put('/me/profile', data: {
      'fullName': fullName,
      ..._extraJson(extra),
      if (email != null && email.isNotEmpty) 'email': email,
      if (gender != null) 'gender': gender,
      if (address != null)
        'address': {
          'addressLine': address.line,
          if (address.landmark != null && address.landmark!.isNotEmpty) 'landmark': address.landmark,
          'lat': address.lat,
          'lng': address.lng,
        },
    });
    return Me.fromJson(Map<String, dynamic>.from(r.data as Map));
  }
}

/// Demo mode: starts unregistered so the sign-up form is shown once.
class FakeProfileRepository implements ProfileRepository {
  Map<String, dynamic> _me = {'phone': '+923001111111', 'is_registered': false, 'addresses': []};

  @override
  Future<Me> me() async => Me.fromJson(_me);

  @override
  Future<Me> save({required String fullName, String? email, String? gender, ({String line, String? landmark, double lat, double lng})? address, ProfileExtra? extra}) async {
    await Future<void>.delayed(const Duration(milliseconds: 500));
    _me = {
      ..._me,
      if (extra?.fatherName != null) 'father_name': extra!.fatherName,
      if (extra?.cnic != null && extra!.cnic!.isNotEmpty) ...{'cnic': '*****-*******-*', 'has_cnic': true},
      'full_name': fullName,
      'email': email,
      'gender': gender,
      'is_registered': true,
      if (address != null)
        'addresses': [
          {'id': 'a1', 'label': 'Ghar', 'address_line': address.line, 'landmark': address.landmark, 'lat': address.lat, 'lng': address.lng, 'is_default': true},
        ],
    };
    return Me.fromJson(_me);
  }
}
