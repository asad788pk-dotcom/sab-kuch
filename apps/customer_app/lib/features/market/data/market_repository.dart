import 'package:flutter_core/flutter_core.dart';

import 'basket.dart';
import 'market.dart';

abstract class MarketRepository {
  Future<List<BizType>> types();
  Future<SearchResult> search(String q, {double? lat, double? lng});
  Future<List<Business>> nearby(String type, {int? categoryId, required double lat, required double lng});
  Future<Business> business(String id);
  Future<List<Product>> products(String storeId);

  /// A shop's items matching [q] (the server searches the whole shop, also past the first pages).
  Future<List<Product>> searchProducts(String storeId, String q);

  /// The next page (30 items) of a big shop, after the first [products] load.
  Future<List<Product>> productsPage(String storeId, int page);
  /// Saman from the nearby shops of one business type, optionally inside one box (and its smaller boxes).
  Future<List<Product>> browse(String type, {int? categoryId, required double lat, required double lng});
  Future<Cart> cart(String storeId);
  Future<void> setQty(String storeId, String variantId, int qty);
  Future<String> checkout(String storeId, {required String address, required double lat, required double lng, String? note});
  Future<Booking> book({
    required String typeSlug, int? categoryId, String? storeId, required String address, required double lat, required double lng,
    required String date, required String slot, required String description,
  });
  Future<List<Booking>> myBookings();
  Future<Booking> booking(String id);
  Future<void> cancelBooking(String id, {String? reason});

  // "Meri cart": several shops in one cart, one payment, one bill per shop.
  Future<Basket> basket({required double lat, required double lng});
  /// Keep a pharmacist's medicine bill in the cart (with the customer's own lower quantities).
  Future<void> keepBill(String quotationId, {Map<String, int> quantities = const {}});
  Future<void> dropBill(String quotationId);
  Future<PlacedGroup> checkoutAll({required List<String> parts, required String address, required double lat, required double lng, String? note});
  Future<OrderGroup> orderGroup(String id);
  Future<String?> cancelGroup(String id);

  /// The newest group order placed after [since], if any: used when "Order lagayein" timed out,
  /// to find out whether the order went through after all.
  Future<String?> groupPlacedSince(DateTime since);
}

class ApiMarketRepository implements MarketRepository {
  ApiMarketRepository(this._api);
  final ApiClient _api;

  @override
  Future<List<BizType>> types() async {
    final r = await _api.dio.get('/business-types', queryParameters: {'cityId': 1});
    return [for (final t in r.data as List) BizType.fromJson(t as Map)];
  }

  @override
  Future<SearchResult> search(String q, {double? lat, double? lng}) async {
    final r = await _api.dio.get('/search', queryParameters: {'q': q, 'cityId': 1, if (lat != null) 'lat': lat, if (lng != null) 'lng': lng});
    return SearchResult.fromJson(r.data as Map);
  }

  @override
  Future<List<Business>> nearby(String type, {int? categoryId, required double lat, required double lng}) async {
    final r = await _api.dio.get('/businesses/nearby',
        queryParameters: {'type': type, if (categoryId != null) 'categoryId': categoryId, 'lat': lat, 'lng': lng});
    return [for (final b in r.data as List) Business.fromJson(b as Map)];
  }

  @override
  Future<Business> business(String id) async => Business.fromJson((await _api.dio.get('/businesses/$id')).data as Map);

  @override
  Future<List<Product>> products(String storeId) async {
    final r = await _api.dio.get('/stores/$storeId/products', queryParameters: {'page': 1});
    final out = [for (final p in r.data as List) Product.fromJson(p as Map)];
    // A big shop: read a few more pages (30 a page); the rest comes with "Aur saman dekhein" or a search.
    for (var page = 2; page <= 6 && out.length == (page - 1) * 30; page++) {
      final more = await _api.dio.get('/stores/$storeId/products', queryParameters: {'page': page});
      out.addAll([for (final p in more.data as List) Product.fromJson(p as Map)]);
    }
    return out;
  }

  @override
  Future<List<Product>> searchProducts(String storeId, String q) async {
    final r = await _api.dio.get('/stores/$storeId/products', queryParameters: {'q': q, 'page': 1});
    return [for (final p in r.data as List) Product.fromJson(p as Map)];
  }

  @override
  Future<List<Product>> productsPage(String storeId, int page) async {
    final r = await _api.dio.get('/stores/$storeId/products', queryParameters: {'page': page});
    return [for (final p in r.data as List) Product.fromJson(p as Map)];
  }

  @override
  Future<List<Product>> browse(String type, {int? categoryId, required double lat, required double lng}) async {
    final r = await _api.dio.get('/products/browse',
        queryParameters: {'type': type, if (categoryId != null) 'categoryId': categoryId, 'lat': lat, 'lng': lng});
    return [for (final p in r.data as List) Product.fromJson(p as Map)];
  }

  @override
  Future<Cart> cart(String storeId) async => Cart.fromJson((await _api.dio.get('/carts/$storeId')).data as Map);

  @override
  Future<void> setQty(String storeId, String variantId, int qty) =>
      _api.dio.put('/carts/$storeId/items', data: {'variantId': variantId, 'quantity': qty});

  @override
  Future<String> checkout(String storeId, {required String address, required double lat, required double lng, String? note}) async {
    final r = await _api.dio.post('/orders/checkout', data: {
      'storeId': storeId, 'addressText': address, 'lat': lat, 'lng': lng, 'paymentMethod': 'COD', if (note != null && note.isNotEmpty) 'note': note,
    });
    return '${(r.data as Map)['id']}';
  }

  @override
  Future<Booking> book({
    required String typeSlug, int? categoryId, String? storeId, required String address, required double lat, required double lng,
    required String date, required String slot, required String description,
  }) async {
    final r = await _api.dio.post('/bookings', data: {
      'typeSlug': typeSlug, if (categoryId != null) 'categoryId': categoryId, if (storeId != null) 'storeId': storeId,
      'addressText': address, 'lat': lat, 'lng': lng, 'preferredDate': date, 'timeSlot': slot, 'description': description,
    });
    return Booking.fromJson(r.data as Map);
  }

  @override
  Future<List<Booking>> myBookings() async => [for (final b in (await _api.dio.get('/bookings/mine')).data as List) Booking.fromJson(b as Map)];

  @override
  Future<Booking> booking(String id) async => Booking.fromJson((await _api.dio.get('/bookings/$id')).data as Map);

  @override
  Future<void> cancelBooking(String id, {String? reason}) => _api.dio.post('/bookings/$id/cancel', data: {if (reason != null) 'reason': reason});

  @override
  Future<Basket> basket({required double lat, required double lng}) async =>
      Basket.fromJson((await _api.dio.get('/basket', queryParameters: {'lat': lat, 'lng': lng})).data as Map);

  @override
  Future<void> keepBill(String quotationId, {Map<String, int> quantities = const {}}) => _api.dio.put('/basket/quotations/$quotationId',
      data: {if (quantities.isNotEmpty) 'items': [for (final e in quantities.entries) {'id': e.key, 'quantity': e.value}]});

  @override
  Future<void> dropBill(String quotationId) => _api.dio.delete('/basket/quotations/$quotationId');

  @override
  Future<PlacedGroup> checkoutAll({required List<String> parts, required String address, required double lat, required double lng, String? note}) async {
    final r = await _api.dio.post('/basket/checkout', data: {
      'parts': parts, 'addressText': address, 'lat': lat, 'lng': lng, 'paymentMethod': 'COD', if (note != null && note.isNotEmpty) 'note': note,
    });
    return PlacedGroup.fromJson(r.data as Map);
  }

  @override
  Future<OrderGroup> orderGroup(String id) async => OrderGroup.fromJson((await _api.dio.get('/order-groups/$id')).data as Map);

  @override
  Future<String?> cancelGroup(String id) async => _s((await _api.dio.post('/order-groups/$id/cancel', data: const {})).data['message']);

  @override
  Future<String?> groupPlacedSince(DateTime since) async {
    final rows = (await _api.dio.get('/order-groups/mine')).data as List;
    for (final g in rows) {
      final at = DateTime.tryParse('${(g as Map)['created_at']}');
      // A minute of slack: the phone's clock and the server's are rarely the same.
      if (at != null && at.isAfter(since.subtract(const Duration(minutes: 1)))) return '${g['id']}';
    }
    return null;
  }
}

String? _s(Object? v) => v?.toString();

/// DEMO builds: sample types, shops and a plumber, no server.
class FakeMarketRepository implements MarketRepository {
  static const _types = [
    BizType(id: 2, slug: 'grocery', name: 'Grocery', nameUr: 'گروسری', kind: BizKind.shop, tagline: 'Groceries delivered home', taglineUr: 'گھر کا سامان، گھر پر', icon: 'grocery', color: '#43A047', live: true,
        categories: [
          BizCategory(id: 1, name: 'Flour, rice, lentils', nameUr: 'آٹا، چاول، دال', icon: 'rice', children: [
            BizCategory(id: 11, name: 'Flour', nameUr: 'آٹا', icon: 'rice'), BizCategory(id: 12, name: 'Rice', nameUr: 'چاول', icon: 'rice'), BizCategory(id: 13, name: 'Lentils', nameUr: 'دال', icon: 'rice'),
          ]),
          BizCategory(id: 2, name: 'Milk & yogurt', nameUr: 'دودھ، دہی', icon: 'milk'),
          BizCategory(id: 3, name: 'Spices', nameUr: 'مصالحے', icon: 'spice'),
          BizCategory(id: 4, name: 'Snacks & drinks', nameUr: 'اسنیکس اور ڈرنکس', icon: 'snack'),
        ]),
    BizType(id: 3, slug: 'cosmetics', name: 'Cosmetics', nameUr: 'کاسمیٹکس', kind: BizKind.shop, tagline: 'Makeup and skin care', taglineUr: 'میک اپ اور اسکن کیئر', icon: 'cosmetics', color: '#D81B60', live: true,
        categories: [
          BizCategory(id: 21, name: 'Makeup', icon: 'makeup', children: [BizCategory(id: 211, name: 'Lipstick', icon: 'makeup'), BizCategory(id: 212, name: 'Kajal', nameUr: 'کاجل', icon: 'makeup')]),
          BizCategory(id: 22, name: 'Skin care', icon: 'skin'),
        ]),
    BizType(id: 4, slug: 'fresh-produce', name: 'Fresh Produce', nameUr: 'تازہ سبزی', kind: BizKind.shop, tagline: 'Fresh from the market', taglineUr: 'منڈی سے تازہ', icon: 'fresh', color: '#7CB342', live: true),
    BizType(id: 5, slug: 'home-services', name: 'Home Services', nameUr: 'گھر کی سروسز', kind: BizKind.service, tagline: 'Plumber, electrician, painter at home', taglineUr: 'پلمبر، الیکٹریشن، پینٹر گھر پر',
        icon: 'home_repair', color: '#1E88E5', providerLabel: 'Technician', visitFee: 300, live: true,
        categories: [BizCategory(id: 19, name: 'Plumber', nameUr: 'پلمبر', icon: 'plumbing'), BizCategory(id: 18, name: 'Electrician', nameUr: 'الیکٹریشن', icon: 'electric')]),
    BizType(id: 7, slug: 'wholesale', name: 'Wholesale', nameUr: 'ہول سیل', kind: BizKind.shop, tagline: 'Plastic, packing, bulk goods', taglineUr: 'پلاسٹک، پیکنگ، تھوک سامان', icon: 'warehouse', color: '#6D4C41'),
  ];
  static const _shop = Business(id: 'demo-shop', name: 'Usman Karyana', address: 'Gulgasht, Multan', distanceM: 900, typeSlug: 'grocery', typeName: 'Grocery');
  static const _plumber = Business(id: 'demo-plumber', name: 'Akram Plumbing Services', address: 'Gulgasht, Multan', distanceM: 960, visitFee: 300,
      kind: BizKind.service, typeSlug: 'home-services', typeName: 'Home Services', categoryNames: ['Plumber']);
  final Map<String, int> _cart = {};
  final List<Booking> _bookings = [];
  static const _products = [
    Product(id: 'p1', name: 'Basmati Rice', categoryId: 12, variants: [Variant(id: 'v1', label: '1 kg', price: 380), Variant(id: 'v2', label: '5 kg', price: 1850)]),
    Product(id: 'p2', name: 'Milk (Olpers)', categoryId: 2, variants: [Variant(id: 'v3', label: '1 litre', price: 290)]),
    Product(id: 'p3', name: 'Chakki Flour 10 kg', categoryId: 11, variants: [Variant(id: 'v4', label: '10 kg', price: 1450)]),
    Product(id: 'p4', name: 'Masoor Lentils', categoryId: 13, variants: [Variant(id: 'v5', label: '1 kg', price: 420)]),
  ];

  Future<void> _wait() => Future<void>.delayed(const Duration(milliseconds: 250));

  @override
  Future<List<BizType>> types() async {
    await _wait();
    return _types;
  }
  @override
  Future<SearchResult> search(String q, {double? lat, double? lng}) async {
    await _wait();
    final w = q.toLowerCase();
    return SearchResult(
      types: _types.where((t) => t.name.toLowerCase().contains(w)).toList(),
      businesses: [_shop, _plumber].where((b) => b.name.toLowerCase().contains(w) || b.categoryNames.any((c) => c.toLowerCase().contains(w))).toList(),
      products: [for (final p in _products) if (p.name.toLowerCase().contains(w)) Product(id: p.id, name: p.name, storeId: 'demo-shop', storeName: 'Usman Karyana', price: p.variants.first.price)],
    );
  }

  @override
  Future<List<Business>> nearby(String type, {int? categoryId, required double lat, required double lng}) async {
    await _wait();
    return type == 'home-services' ? [_plumber] : [_shop];
  }
  @override
  Future<Business> business(String id) async {
    await _wait();
    return id == 'demo-plumber' ? _plumber : _shop;
  }
  @override
  Future<List<Product>> products(String storeId) async {
    await _wait();
    return _products;
  }
  @override
  Future<List<Product>> searchProducts(String storeId, String q) async =>
      [for (final p in _products) if (p.name.toLowerCase().contains(q.toLowerCase())) p];
  @override
  Future<List<Product>> productsPage(String storeId, int page) async => const [];
  @override
  Future<List<Product>> browse(String type, {int? categoryId, required double lat, required double lng}) async {
    await _wait();
    if (type != 'grocery') return const [];
    final ids = categoryId == null ? null : {categoryId, ...?_types.first.pathTo(categoryId).lastOrNull?.children.map((c) => c.id)};
    return [
      for (final p in _products)
        if (ids == null || ids.contains(p.categoryId))
          Product(id: p.id, name: p.name, categoryId: p.categoryId, storeId: 'demo-shop', storeName: 'Usman Karyana', price: p.variants.first.price, distanceM: 900),
    ];
  }

  @override
  Future<Cart> cart(String storeId) async {
    final lines = <CartLine>[];
    for (final p in _products) {
      for (final v in p.variants) {
        final q = _cart[v.id] ?? 0;
        if (q > 0) lines.add(CartLine(variantId: v.id, name: p.name, label: v.label, qty: q, unitPrice: v.price));
      }
    }
    return Cart(lines: lines, subtotal: lines.fold<num>(0, (s, l) => s + l.qty * l.unitPrice));
  }

  @override
  Future<void> setQty(String storeId, String variantId, int qty) async => qty <= 0 ? _cart.remove(variantId) : _cart[variantId] = qty;
  @override
  Future<String> checkout(String storeId, {required String address, required double lat, required double lng, String? note}) async {
    _cart.clear();
    return 'o1';
  }

  @override
  Future<Booking> book({
    required String typeSlug, int? categoryId, String? storeId, required String address, required double lat, required double lng,
    required String date, required String slot, required String description,
  }) async {
    await _wait();
    final b = Booking(id: 'b${_bookings.length + 1}', number: 'SRV-MUL-DEMO-${_bookings.length + 1}', status: BookingStatus.requested,
        typeName: 'Home Services', category: 'Plumber', date: date, slot: slot, description: description, address: address, visitFee: 300, code: '4821',
        createdAt: DateTime.now());
    _bookings.insert(0, b);
    return b;
  }

  @override
  Future<List<Booking>> myBookings() async => List.of(_bookings);
  @override
  Future<Booking> booking(String id) async => _bookings.firstWhere((b) => b.id == id);
  @override
  Future<void> cancelBooking(String id, {String? reason}) async {
    final i = _bookings.indexWhere((b) => b.id == id);
    final b = _bookings[i];
    _bookings[i] = Booking(id: b.id, number: b.number, status: BookingStatus.cancelled, typeName: b.typeName, category: b.category, date: b.date,
        slot: b.slot, description: b.description, address: b.address, visitFee: b.visitFee);
  }

  // Demo cart: the one sample shop, Rs 150 delivery.
  OrderGroup? _group;

  @override
  Future<Basket> basket({required double lat, required double lng}) async {
    await _wait();
    final c = await cart('demo-shop');
    if (c.lines.isEmpty) return const Basket();
    final part = BasketPart(
      key: 'shop:demo-shop', isMedicineBill: false, storeId: 'demo-shop', storeName: 'Grocery #DEMO', typeName: 'Grocery', color: '#43A047',
      items: [for (final l in c.lines) BasketItem(variantId: l.variantId, name: l.name, label: l.label, quantity: l.qty, unitPrice: l.unitPrice, lineTotal: l.qty * l.unitPrice)],
      subtotal: c.subtotal, deliveryFee: 150, deliveryFeeNormal: 150, total: c.subtotal + 150,
    );
    return Basket(parts: [part], subtotal: c.subtotal, deliveryFee: 150, total: c.subtotal + 150, canOrder: true);
  }

  @override
  Future<void> keepBill(String quotationId, {Map<String, int> quantities = const {}}) async {}
  @override
  Future<void> dropBill(String quotationId) async {}

  @override
  Future<PlacedGroup> checkoutAll({required List<String> parts, required String address, required double lat, required double lng, String? note}) async {
    final b = await basket(lat: lat, lng: lng);
    _cart.clear();
    final p = b.parts.first;
    _group = OrderGroup(id: 'g1', number: 'G-MUL-DEMO-00001', status: 'placed', address: address, subtotal: b.subtotal, deliveryFee: 150,
        deliverySaving: 0, total: b.total ?? 0, amountDue: b.total ?? 0, bills: [
      GroupBill(orderId: 'o1', orderNumber: 'MUL-DEMO-00001', status: 'placed', storeName: p.storeName, typeName: p.typeName, color: p.color,
          subtotal: p.subtotal, deliveryFee: 150, total: p.total ?? 0,
          items: [for (final i in p.items) GroupBillLine(name: i.name, label: i.label, quantity: i.quantity, lineTotal: i.lineTotal)]),
    ]);
    return PlacedGroup(groupId: 'g1', groupNumber: _group!.number, total: _group!.total, orderIds: const ['o1']);
  }

  @override
  Future<OrderGroup> orderGroup(String id) async => _group!;
  @override
  Future<String?> cancelGroup(String id) async => null;

  @override
  Future<String?> groupPlacedSince(DateTime since) async => null;
}
