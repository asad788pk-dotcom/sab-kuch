import { api } from './api';
import { tx } from '@/lib/lang';

/** Row of GET /orders/store/:storeId */
export interface StoreOrder {
  id: string;
  order_number: string;
  status: string;
  order_flow: string;
  total_amount: string;
  /** Medicines only (the pharmacy's bill, before commission). */
  subtotal?: string;
  payment_method: string;
  delivery_mode: string;
  created_at: string;
  /** Live countdown for the current step (accept / pack / rider / delivery). */
  timer_label?: string | null;
  timer_started_at?: string | null;
  timer_due_at?: string | null;
  /** >0: this order came from another pharmacy that could not do it. */
  handover_count?: number;
  /** 'pending' while the customer decides on a changed bill. */
  change_status?: string | null;
  /** The customer raised or lowered quantities on the pharmacist's bill before ordering ("order update hua"). */
  customer_changed?: boolean;
  /** A rider already has this order (may be on the way while the pharmacy still packs). */
  has_rider?: boolean;
  /** A rider is being asked right now. */
  rider_called?: boolean;
}
export interface OrderItem {
  id: string; product_name: string; variant_label: string; quantity: number; unit_price: string; line_total: string;
  /** Quantity on the pharmacist's bill (prescription orders); differs from quantity when the customer changed it. */
  quoted_quantity?: number | null;
  /** Most units for the customer's chosen days, if the prescription had a days limit. */
  supply_max?: number | null;
}
export interface ChangeLine { name: string; label?: string; quantity: number; unitPrice: number; note?: string }
export interface OrderDetail extends StoreOrder {
  subtotal?: string; delivery_fee?: string; commission_amount?: string; discount_amount?: string;
  /** 'advance' = the SAB KUCH rider pays the shop its share (bill - discount - commission) in cash at pickup. */
  rider_money_mode?: 'credit' | 'advance' | null;
  /** What the customer was told when the shop sent less of a raised medicine. */
  customer_notice?: string | null;
  items: OrderItem[]; delivery_address?: string; rider_name?: string | null; rider_phone?: string | null;
  /** The customer's own photos and typed list (prescription orders). */
  rx?: { kind: string; image_urls: string[]; customer_items?: { name: string; quantity?: number; unit?: string }[] | null; customer_note?: string | null } | null;
  handovers?: { reason: string; created_at: string }[];
  /** Medicines the customer took off the pharmacist's bill (only on an updated order). */
  removed_items?: { name: string; quantity: number }[];
}

export const ACTIVE = ['placed', 'accepted', 'ready_for_pickup', 'rider_assigned', 'picked_up'];

export const STATUS_UR: Record<string, string> = {
  pending_payment: tx('Waiting for payment', 'ادائیگی کا انتظار'),
  placed: tx('New order', 'نیا آرڈر'),
  accepted: tx('Being prepared', 'تیار ہو رہا ہے'),
  ready_for_pickup: tx('Packed, waiting for rider', 'پیک ہے، رائیڈر کا انتظار'),
  rider_assigned: tx('Rider on the way', 'رائیڈر آ رہا ہے'),
  picked_up: tx('Picked up by rider', 'رائیڈر لے گیا'),
  delivered: tx('Delivered', 'ڈیلیور ہو گیا'),
  cancelled: tx('Cancelled', 'کینسل'),
  rejected: tx('Rejected', 'منع کر دیا'),
  returned: tx('Returned', 'واپس'),
};

export const ordersApi = {
  list: (storeId: string) => api<StoreOrder[]>(`/orders/store/${storeId}`),
  detail: (id: string) => api<OrderDetail>(`/orders/${id}`),
  /** trims: a medicine the customer raised but the shop has less of: send what it has (at least the bill's quantity). */
  accept: (id: string, trims: { itemId: string; quantity: number }[] = []) =>
    api(`/orders/${id}/accept`, { method: 'POST', body: JSON.stringify(trims.length ? { trims } : {}) }),
  reject: (id: string, reason: string) => api(`/orders/${id}/reject`, { method: 'POST', body: JSON.stringify({ reason }) }),
  change: (id: string, lines: ChangeLine[], note?: string) =>
    api<{ changeId: string; newTotal: number }>(`/orders/${id}/changes`, { method: 'POST', body: JSON.stringify({ lines, note }) }),
  ready: (id: string) => api(`/orders/${id}/ready`, { method: 'POST' }),
  /** Call the nearest SAB KUCH rider now, even while still packing, so the rider travels while the pack is made. */
  callRider: (id: string) => api(`/orders/${id}/request-platform-rider`, { method: 'POST' }),
  deliverOwn: (id: string, otp: string) => api(`/orders/${id}/deliver`, { method: 'POST', body: JSON.stringify({ otp }) }),
};

/** GET /stores/:id/account: the pharmacy's money, order by order. */
export interface AccountRow {
  id: string; order_number: string; delivered_at: string; delivery_mode: string; payment_method: string;
  bill: number; delivery_fee: number; customer_paid: number; commission: number; your_share: number;
  cash_with: 'rider' | 'company' | 'shop';
}
export interface Account {
  summary: { orders: number; bills: number; commission: number; yourShare: number; withRiders: number; withCompany: number;
    cashAtShop: number; deliveryNotYours: number; pendingPayout: number; paidOut: number };
  /** The commission rule now and the next planned change (null = none planned). */
  commission?: { now: CommissionRule; next: (CommissionRule & { from: string }) | null };
  orders: AccountRow[];
}
export interface CommissionRule { type: 'percent' | 'fixed'; rate: number; fixed: number; min: number | null; max: number | null }
export const accountApi = { get: (storeId: string) => api<Account>(`/stores/${storeId}/account`) };
