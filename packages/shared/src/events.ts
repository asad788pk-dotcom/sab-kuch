/**
 * Socket.IO contract (namespace "/rt"). Server -> client events are pushed into rooms:
 *   user:{userId}      every logged-in client joins its own room
 *   store:{storeId}    vendor panel / pharmacist screens of that store
 *   rider:{riderId}    rider app
 *   order:{orderId}    customer + store + rider while the order is live (tracking)
 *   admin:city:{cityId} admin live ops board
 */
import type { OrderStatus, RxRequestStatus } from './enums';
import type { PrescriptionExtraction } from './prescription';

export const WS_NAMESPACE = '/rt';

export interface ServerToClientEvents {
  // ---- Prescription flow ----
  'rx.status': (p: { requestId: string; status: RxRequestStatus; extraction?: PrescriptionExtraction }) => void;
  'rx.new_request': (p: {                       // -> store:{id}  (pharmacies within 3 km)
    requestId: string; distanceM: number; imageUrls: string[];
    extraction: PrescriptionExtraction | null; expiresAt: string;
    /** Days of medicine the customer asked for; null = full course. Bills are capped to this. */
    supplyDays?: number | null;
  }) => void;
  'rx.request_closed': (p: { requestId: string; reason: 'accepted_elsewhere' | 'expired' | 'cancelled' | 'rejected_by_customer' }) => void;
  'rx.quotation_received': (p: {                // -> user:{customerId}
    requestId: string; quotationId: string; storeId: string; storeName: string;
    distanceM: number; total: number; etaMinutes: number | null; validUntil: string;
  }) => void;
  'rx.quotation_accepted': (p: { quotationId: string; orderId: string; updated?: boolean }) => void; // -> store
  'rx.chat': (p: {                              // -> user:{customerId} and store:{id}
    requestId: string; storeId: string;
    message: { id: string; sender: 'customer' | 'store'; body: string | null; audio_url: string | null; audio_sec: number | null; image_url?: string | null; created_at: string };
  }) => void;
  /** Photo chat about a service job, an order or a shop question (-> user:{customerId} and store:{id}). */
  'chat.message': (p: {
    topic: 'booking' | 'order' | 'shop'; topicId: string; storeId: string | null;
    message: { id: string; sender: 'customer' | 'store' | 'office'; body: string | null; image_url: string | null; link_url: string | null; created_at: string };
  }) => void;

  // ---- Orders (both flows) ----
  'order.new': (p: { orderId: string; orderNumber: string; flow: string; total: number; handover?: boolean; updated?: boolean; packNow?: boolean }) => void; // -> store
  'order.withdrawn': (p: { orderId: string; reason: string }) => void; // -> store (order moved to another pharmacy)
  'order.change_request': (p: { orderId: string; changeId: string; newTotal: number }) => void; // -> customer
  'order.change_decided': (p: { orderId: string; changeId: string; approved: boolean }) => void; // -> store
  'order.status': (p: { orderId: string; status: OrderStatus; at: string; note?: string }) => void; // -> order room
  'order.rider_location': (p: { orderId: string; lat: number; lng: number; heading?: number; at: string }) => void;
  'order.eta': (p: { orderId: string; etaMinutes: number }) => void;

  // ---- Dispatch ----
  'dispatch.offer': (p: {                       // -> rider:{id}; rider has `ttlSec` to accept
    offerId: string; orderId: string; storeName: string; storeLat: number; storeLng: number;
    dropLat: number; dropLng: number; distanceToStoreM: number; codAmount: number; riderFee: number; ttlSec: number;
    /** Multi-shop order: this rider already carries another shop's pack of the same customer order. */
    sameTrip?: boolean;
  }) => void;
  'dispatch.offer_revoked': (p: { offerId: string; reason: 'taken' | 'expired' | 'cancelled' }) => void;
  'dispatch.no_rider': (p: { orderId: string }) => void;  // -> store: fall back to own rider / retry

  // ---- Inventory / catalog ----
  'stock.updated': (p: { variantId: string; stock: number; isAvailable: boolean }) => void;
  'store.status': (p: { storeId: string; isOpen: boolean }) => void;

  // ---- Wallet ----
  'wallet.updated': (p: { walletId: string; balance: number }) => void;
  'rider.cod_limit_reached': (p: { cashInHand: number; limit: number }) => void;
  // Advance-balance riders: below the minimum no new orders come until money is put in.
  'rider.balance_low': (p: { balance: number; minBalance: number }) => void;
  // Money sent to the company (top-up or cash handed in) approved / turned down, or the admin changed the rider's money mode.
  'rider.money': (p: { requestId?: string; status?: 'verified' | 'rejected'; amount?: number; balance?: number; note?: string | null; mode?: 'credit' | 'advance' }) => void;

  // ---- Sign-up applications ----
  'kyc.decision': (p: { kind: 'rider' | 'store'; id: string; status: 'approved' | 'rejected'; note: string | null }) => void; // -> user
  'admin.application': (p: { kind: 'rider' | 'store'; id: string; name: string }) => void; // -> admin:city:{id}
  'admin.escalation': (p: { orderId: string; orderNumber: string; body: string }) => void; // -> admin:city:{id}
  'admin.bank_changed': (p: { kind: 'customer' | 'store' | 'rider'; id: string }) => void; // -> admin:city:{id}

  // ---- Service bookings (plumber, electrician, mechanic ...) ----
  'booking.new': (p: {                          // -> store:{id} (providers of that type nearby)
    bookingId: string; bookingNumber: string; category: string | null; distanceM: number;
    preferredDate: string; timeSlot: string; description: string;
  }) => void;
  'booking.closed': (p: { bookingId: string; reason: 'taken' | 'cancelled' | 'expired' }) => void; // -> store:{id}
  'booking.status': (p: { bookingId: string; status: BookingStatus; at: string; note?: string }) => void; // -> user + store
}

export type BookingStatus = 'requested' | 'accepted' | 'on_the_way' | 'started' | 'completed' | 'cancelled' | 'expired';

export interface ClientToServerEvents {
  'rider.location': (p: { lat: number; lng: number; heading?: number; speed?: number; orderId?: string }) => void;
  'rider.online': (p: { online: boolean }) => void;
  'dispatch.respond': (p: { offerId: string; accept: boolean }, ack: (r: { ok: boolean; error?: string }) => void) => void;
  'order.subscribe': (p: { orderId: string }, ack: (r: { ok: boolean }) => void) => void;
  'order.unsubscribe': (p: { orderId: string }) => void;
  'rx.seen': (p: { requestId: string }) => void; // pharmacist opened the request
}
