// Mirrors the Postgres enums in packages/db/migrations/0001_init.sql
export type OrderFlow = 'prescription_quote' | 'direct_cart';
export type DeliveryMode = 'store_rider' | 'platform_rider' | 'self_pickup';
export type PaymentMethod = 'COD' | 'JAZZCASH' | 'EASYPAISA' | 'RAAST' | 'CARD' | 'WALLET';
export type UnitType =
  | 'piece' | 'pack' | 'strip' | 'box' | 'bottle' | 'tube' | 'dozen'
  | 'kg' | 'gram' | 'liter' | 'ml';

export type OrderStatus =
  | 'pending_payment' | 'placed' | 'accepted' | 'ready_for_pickup' | 'rider_assigned'
  | 'picked_up' | 'delivered' | 'cancelled' | 'rejected' | 'returned';

/** Allowed order status transitions (enforced in OrdersService). */
export const ORDER_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  pending_payment: ['placed', 'cancelled'],
  placed: ['accepted', 'rejected', 'cancelled'],
  accepted: ['ready_for_pickup', 'cancelled'],
  ready_for_pickup: ['rider_assigned', 'picked_up', 'cancelled'],
  rider_assigned: ['picked_up', 'ready_for_pickup', 'cancelled'],
  picked_up: ['delivered', 'returned'],
  delivered: [],
  cancelled: [],
  rejected: [],
  returned: [],
};

export type RxRequestStatus =
  | 'uploaded' | 'ocr_processing' | 'ocr_done' | 'ocr_failed'
  | 'broadcasted' | 'quoted' | 'accepted' | 'expired' | 'cancelled';
