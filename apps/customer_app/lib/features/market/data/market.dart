import 'package:flutter/material.dart';
import 'package:flutter_core/flutter_core.dart';
import '../../../app/config.dart';

/// Every kind of business the admin has added (Grocery, Plumber, Wholesale ...), their businesses, products and
/// service bookings. Pharmacy keeps its own screens; this is everything else.

num _n(Object? v) => v is num ? v : num.tryParse('${v ?? ''}') ?? 0;
num? _nn(Object? v) => v == null ? null : _n(v);
String? _s(Object? v) => v?.toString();

enum BizKind { rx, shop, service }

BizKind _kind(Object? v) => switch (v) { 'service' => BizKind.service, 'rx' => BizKind.rx, _ => BizKind.shop };

/// "#1E88E5" -> Color; brand colour when missing.
Color hexColor(String? h) {
  final v = int.tryParse((h ?? '').replaceFirst('#', ''), radix: 16);
  return v == null ? SkColors.brand : Color(0xFF000000 | v);
}

/// Icon keys the admin can choose -> Material icons.
IconData bizIcon(String? key) => switch (key) {
      'pharmacy' || 'medical' => Icons.local_pharmacy_outlined,
      'grocery' || 'rice' => Icons.local_grocery_store_outlined,
      'cosmetics' || 'makeup' => Icons.face_retouching_natural_outlined,
      'skin' => Icons.spa_outlined,
      'hair' || 'salon' => Icons.content_cut,
      'perfume' => Icons.air,
      'fresh' || 'vegetable' || 'leaf' => Icons.eco_outlined,
      'fruit' => Icons.apple,
      'home_repair' || 'build' || 'tools' => Icons.home_repair_service_outlined,
      'plumbing' => Icons.plumbing,
      'electric' || 'power' => Icons.electrical_services,
      'paint' => Icons.format_paint_outlined,
      'ac' => Icons.ac_unit,
      'carpenter' => Icons.carpenter,
      'cleaning' || 'laundry' => Icons.cleaning_services_outlined,
      'phone' || 'computer' => Icons.phone_android,
      'bike' || 'car' => Icons.two_wheeler,
      'truck' => Icons.local_shipping_outlined,
      'warehouse' => Icons.warehouse_outlined,
      'plastic' || 'package' => Icons.inventory_2_outlined,
      'cup' => Icons.local_cafe_outlined,
      'milk' => Icons.egg_outlined,
      'oil' => Icons.water_drop_outlined,
      'spice' => Icons.whatshot_outlined,
      'snack' || 'bakery' => Icons.bakery_dining_outlined,
      'restaurant' || 'meat' => Icons.restaurant,
      'book' || 'school' => Icons.menu_book_outlined,
      'tailor' => Icons.checkroom,
      'pets' => Icons.pets,
      'gift' => Icons.card_giftcard,
      'sports' => Icons.sports_cricket_outlined,
      _ => Icons.storefront_outlined,
    };

/// One box (category) of a business type. A box can hold smaller boxes (children), like "Lipstick" inside "Makeup".
class BizCategory {
  const BizCategory({required this.id, required this.name, this.nameUr, this.icon, this.imageUrl, this.visitFee, this.children = const []});
  final int id;
  final String name;
  final String? nameUr;
  final String? icon;
  final String? imageUrl;
  final num? visitFee;
  final List<BizCategory> children;
  factory BizCategory.fromJson(Map j) => BizCategory(
        id: _n(j['id']).toInt(), name: '${j['name']}', nameUr: _s(j['name_ur']), icon: _s(j['icon']), imageUrl: _s(j['image_url']),
        visitFee: _nn(j['visit_fee']),
        children: [for (final c in (j['children'] as List? ?? const [])) BizCategory.fromJson(c as Map)],
      );
}

class BizType {
  const BizType({
    required this.id, required this.slug, required this.name, this.nameUr, required this.kind, String? tagline, this.taglineUr, this.description,
    this.icon, this.color, this.providerLabel, this.visitFee = 0, this.minOrder = 0, this.live = false, this.categories = const [],
  }) : taglineEn = tagline;
  final int id;
  final String slug;
  final String name;
  final String? nameUr;
  final BizKind kind;
  final String? taglineEn;
  final String? taglineUr;
  /// The short line in the chosen language (English when no Urdu line was written).
  String? get tagline => isUrdu && taglineUr != null ? taglineUr : taglineEn;
  final String? description;
  final String? icon;
  final String? color;
  final String? providerLabel;
  final num visitFee;
  final num minOrder;
  final bool live;
  final List<BizCategory> categories;
  Color get tint => hexColor(color);

  /// The box with this id and the boxes above it (top first): [Makeup, Lipstick]. Empty when not found.
  List<BizCategory> pathTo(int id) {
    for (final c in categories) {
      if (c.id == id) return [c];
      for (final k in c.children) {
        if (k.id == id) return [c, k];
      }
    }
    return const [];
  }
  factory BizType.fromJson(Map j) => BizType(
        id: _n(j['id']).toInt(), slug: '${j['slug']}', name: '${j['name']}', nameUr: _s(j['name_ur']), kind: _kind(j['kind']),
        tagline: _s(j['tagline']), taglineUr: _s(j['tagline_ur']), description: _s(j['description']), icon: _s(j['icon']), color: _s(j['color']),
        providerLabel: _s(j['provider_label']), visitFee: _n(j['visit_fee']), minOrder: _n(j['min_order_amount']), live: j['live'] == true,
        categories: [for (final c in (j['categories'] as List? ?? const [])) BizCategory.fromJson(c as Map)],
      );
}

class Business {
  const Business({
    required this.id, required this.name, this.address, this.description, this.isOpen = true, this.rating = 0, this.distanceM,
    this.visitFee, this.categoryNames = const [], this.typeSlug, this.typeName, this.kind = BizKind.shop, this.color, this.icon,
    this.productCategories = const [],
  });
  final String id;
  final String name;
  final String? address;
  final String? description;
  final bool isOpen;
  final num rating;
  final num? distanceM;
  final num? visitFee;
  final List<String> categoryNames;
  final String? typeSlug;
  final String? typeName;
  final BizKind kind;
  final String? color;
  final String? icon;
  /// The boxes this shop's saman sits in (for the shelf filter on the shop page).
  final List<BizCategory> productCategories;
  String get distance => distanceM == null ? '' : distanceM! < 1000 ? '${distanceM!.round()} m' : '${(distanceM! / 1000).toStringAsFixed(1)} km';
  factory Business.fromJson(Map j) => Business(
        id: '${j['id']}', name: '${j['store_name']}', address: _s(j['address']), description: _s(j['description']),
        isOpen: j['is_open'] != false, rating: _n(j['rating_avg']), distanceM: _nn(j['distance_m']), visitFee: _nn(j['visit_fee']),
        categoryNames: [
          for (final c in (j['category_names'] as List? ?? const [])) '$c',
          if (j['category_names'] == null)
            for (final c in (j['services'] as List? ?? const [])) '${(c as Map)['name']}',
        ],
        typeSlug: _s(j['type_slug']), typeName: _s(j['type_name']), kind: _kind(j['kind']), color: _s(j['color']), icon: _s(j['icon']),
        productCategories: [for (final c in (j['product_categories'] as List? ?? const [])) BizCategory.fromJson(c as Map)],
      );
}

class Variant {
  const Variant({required this.id, required this.label, required this.price, this.inStock = true});
  final String id;
  final String label;
  final num price;
  final bool inStock;
  factory Variant.fromJson(Map j) => Variant(
      id: '${j['id']}', label: '${j['label'] ?? ''}', price: _n(j['discountPrice'] ?? j['price']), inStock: j['inStock'] != false);
}

class Product {
  const Product({
    required this.id, required this.name, this.categoryId, this.variants = const [], this.storeId, this.storeName, this.price,
    this.listPrice, this.distanceM, this.imageUrl, this.isOpen = true,
  });
  final String id;
  final String name;
  final int? categoryId;
  final List<Variant> variants;
  // Search and shelf (browse) results only:
  final String? storeId;
  final String? storeName;
  final num? price;
  /// Price before the shop's discount (shown struck through when higher than [price]).
  final num? listPrice;
  final num? distanceM;
  final String? imageUrl;
  final bool isOpen;
  factory Product.fromJson(Map j) {
    final imgs = j['image_urls'] ?? j['imageUrls'];
    return Product(
      id: '${j['id']}', name: '${j['name']}', categoryId: _nn(j['category_id'] ?? j['categoryId'])?.toInt(),
      variants: [for (final v in (j['variants'] as List? ?? const [])) Variant.fromJson(v as Map)],
      storeId: _s(j['store_id']), storeName: _s(j['store_name']), price: _nn(j['price']), listPrice: _nn(j['list_price']),
      distanceM: _nn(j['distance_m']), imageUrl: imgs is List && imgs.isNotEmpty ? fileUrl('${imgs.first}') : null, isOpen: j['is_open'] != false,
    );
  }
}

class SearchCategory {
  const SearchCategory({required this.id, required this.name, required this.typeSlug, required this.typeName, required this.kind, this.color, this.icon});
  final int id;
  final String name;
  final String typeSlug;
  final String typeName;
  final BizKind kind;
  final String? color;
  final String? icon;
  factory SearchCategory.fromJson(Map j) => SearchCategory(
      id: _n(j['id']).toInt(), name: '${j['name']}', typeSlug: '${j['type_slug']}', typeName: '${j['type_name']}', kind: _kind(j['kind']),
      color: _s(j['color']), icon: _s(j['icon']));
}

class SearchResult {
  const SearchResult({this.types = const [], this.categories = const [], this.businesses = const [], this.products = const []});
  final List<BizType> types;
  final List<SearchCategory> categories;
  final List<Business> businesses;
  final List<Product> products;
  bool get isEmpty => types.isEmpty && categories.isEmpty && businesses.isEmpty && products.isEmpty;
  factory SearchResult.fromJson(Map j) => SearchResult(
        types: [for (final t in (j['types'] as List? ?? const [])) BizType.fromJson(t as Map)],
        categories: [for (final c in (j['categories'] as List? ?? const [])) SearchCategory.fromJson(c as Map)],
        businesses: [for (final b in (j['businesses'] as List? ?? const [])) Business.fromJson(b as Map)],
        products: [for (final p in (j['products'] as List? ?? const [])) Product.fromJson(p as Map)],
      );
}

class CartLine {
  const CartLine({required this.variantId, required this.name, required this.label, required this.qty, required this.unitPrice});
  final String variantId;
  final String name;
  final String label;
  final int qty;
  final num unitPrice;
  factory CartLine.fromJson(Map j) => CartLine(
      variantId: '${j['variant_id']}', name: '${j['name']}', label: '${j['label'] ?? ''}', qty: _n(j['quantity']).toInt(), unitPrice: _n(j['unit_price']));
}

class Cart {
  const Cart({this.lines = const [], this.subtotal = 0});
  final List<CartLine> lines;
  final num subtotal;
  int qtyOf(String variantId) => lines.where((l) => l.variantId == variantId).fold(0, (s, l) => s + l.qty);
  int get count => lines.fold(0, (s, l) => s + l.qty);
  factory Cart.fromJson(Map j) =>
      Cart(lines: [for (final l in (j['items'] as List? ?? const [])) CartLine.fromJson(l as Map)], subtotal: _n(j['subtotal']));
}

enum BookingStatus {
  requested('Looking for a technician', 'مستری ڈھونڈ رہے ہیں'),
  accepted('Technician accepted the job', 'مستری نے کام لے لیا'),
  onTheWay('Technician is on the way', 'مستری راستے میں ہے'),
  started('Work in progress', 'کام جاری ہے'),
  completed('Job completed', 'کام مکمل'),
  cancelled('Cancelled', 'کینسل ہو گیا'),
  expired('No technician found', 'کوئی مستری نہیں ملا');

  const BookingStatus(this._en, this._ur);
  final String _en, _ur;
  String get label => tx(_en, _ur);
  bool get isOpen => this == requested || this == accepted || this == onTheWay || this == started;
  bool get canCancel => this == requested || this == accepted || this == onTheWay;
  static BookingStatus parse(Object? v) => switch (v) {
        'accepted' => accepted, 'on_the_way' => onTheWay, 'started' => started, 'completed' => completed,
        'cancelled' => cancelled, 'expired' => expired, _ => requested,
      };
}

/// Booking time slots in the chosen language (a getter, so a language switch shows at once).
Map<String, String> get slotLabels => {
      'asap': tx('As soon as possible', 'جتنا جلدی ہو سکے'),
      'morning': tx('Morning (9 to 12)', 'صبح (9 سے 12)'),
      'afternoon': tx('Afternoon (12 to 4)', 'دوپہر (12 سے 4)'),
      'evening': tx('Evening (4 to 8)', 'شام (4 سے 8)'),
    };

class Booking {
  const Booking({
    required this.id, required this.number, required this.status, required this.typeName, this.category, required this.date,
    required this.slot, this.description, this.address, this.visitFee = 0, this.estimate, this.finalAmount, this.code,
    this.providerName, this.providerPhone, this.providerNote, this.color, this.icon, this.createdAt, this.cancelReason,
  });
  final String id;
  final String number;
  final BookingStatus status;
  final String typeName;
  final String? category;
  final String date;
  final String slot;
  final String? description;
  final String? address;
  final num visitFee;
  final num? estimate;
  final num? finalAmount;
  final String? code;
  final String? providerName;
  final String? providerPhone;
  final String? providerNote;
  final String? color;
  final String? icon;
  final DateTime? createdAt;
  final String? cancelReason;
  String get title => category ?? typeName;
  factory Booking.fromJson(Map j) => Booking(
        id: '${j['id']}', number: '${j['booking_number']}', status: BookingStatus.parse(j['status']), typeName: '${j['type_name'] ?? ''}',
        category: _s(j['category']), date: '${j['preferred_date'] ?? ''}', slot: '${j['time_slot'] ?? 'asap'}', description: _s(j['description']),
        address: _s(j['address_text']), visitFee: _n(j['visit_fee']), estimate: _nn(j['estimate']), finalAmount: _nn(j['final_amount']),
        code: _s(j['completion_code']), providerName: _s(j['provider_name']), providerPhone: _s(j['provider_phone']),
        providerNote: _s(j['provider_note']), color: _s(j['color']), icon: _s(j['icon']),
        createdAt: DateTime.tryParse('${j['created_at']}')?.toLocal(), cancelReason: _s(j['cancel_reason']),
      );
}
