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

/// GET /me: who is logged in and whether the sign-up form was filled.
class Me {
  Me.fromJson(Map<String, dynamic> j)
      : phone = j['phone'] as String? ?? '',
        fullName = j['full_name'] as String?,
        email = j['email'] as String?,
        gender = j['gender'] as String?,
        isRegistered = j['is_registered'] == true,
        addresses = [for (final a in (j['addresses'] as List? ?? const [])) SavedAddress.fromJson(Map<String, dynamic>.from(a as Map))];
  final String phone;
  final String? fullName, email, gender;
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
  });
}

class ApiProfileRepository implements ProfileRepository {
  ApiProfileRepository(this._api);
  final ApiClient _api;

  @override
  Future<Me> me() async => Me.fromJson(Map<String, dynamic>.from((await _api.dio.get('/me')).data as Map));

  @override
  Future<Me> save({required String fullName, String? email, String? gender, ({String line, String? landmark, double lat, double lng})? address}) async {
    final r = await _api.dio.put('/me/profile', data: {
      'fullName': fullName,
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
  Future<Me> save({required String fullName, String? email, String? gender, ({String line, String? landmark, double lat, double lng})? address}) async {
    await Future<void>.delayed(const Duration(milliseconds: 500));
    _me = {
      ..._me,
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
