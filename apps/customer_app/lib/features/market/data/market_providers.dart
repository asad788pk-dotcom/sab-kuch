import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:latlong2/latlong.dart';

import '../../../app/config.dart';
import '../../../app/providers.dart';
import '../../addresses/domain/picked_address.dart';
import 'market.dart';
import 'market_repository.dart';

final marketRepositoryProvider = Provider<MarketRepository>(
    (ref) => demoMode ? FakeMarketRepository() : ApiMarketRepository(ref.watch(apiClientProvider)));

/// Business types switched on in Multan (the admin's list). Pharmacy has its own screens, so it is left out here.
final bizTypesProvider = FutureProvider<List<BizType>>((ref) async {
  final all = await ref.watch(marketRepositoryProvider).types();
  return all.where((t) => t.kind != BizKind.rx).toList();
});

/// Where to search from: the delivery address, else the saved home, else Multan centre.
final searchPointProvider = Provider<LatLng>((ref) {
  final picked = ref.watch(deliveryAddressProvider);
  if (picked != null) return picked.point;
  final home = ref.watch(meProvider).valueOrNull?.defaultAddress;
  return home != null ? LatLng(home.lat, home.lng) : multanCentre;
});

final myBookingsProvider = FutureProvider.autoDispose<List<Booking>>((ref) => ref.watch(marketRepositoryProvider).myBookings());
