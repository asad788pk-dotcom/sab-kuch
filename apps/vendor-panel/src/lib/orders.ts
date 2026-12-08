import { api } from './api';

/** Row of GET /orders/store/:storeId */
export interface StoreOrder {
  id: string;
  order_number: string;
  status: string;
  order_flow: string;
  total_amount: string;
  payment_method: string;
  delivery_mode: string;
  created_at: string;
  /** Live countdown for the current step (accept / pack / rider / delivery). */
  timer_label?: string | null;
  timer_started_at?: string | null;
  timer_due_at?: string | null;
}
export interface OrderItem { id: string; product_name: string; variant_label: string; quantity: number; line_total: string }
export interface OrderDetail extends StoreOrder { items: OrderItem[]; delivery_address?: string; rider_name?: string | null; rider_phone?: string | null }

export const ACTIVE = ['placed', 'accepted', 'ready_for_pickup', 'rider_assigned', 'picked_up'];

export const STATUS_UR: Record<string, string> = {
  pending_payment: 'Payment ka intezar',
  placed: 'Naya order',
  accepted: 'Tayyar ho raha hai',
  ready_for_pickup: 'Pack hai, rider ka intezar',
  rider_assigned: 'Rider aa raha hai',
  picked_up: 'Rider le gaya',
  delivered: 'Deliver ho gaya',
  cancelled: 'Cancel',
  rejected: 'Mana kar diya',
  returned: 'Wapis',
};

export const ordersApi = {
  list: (storeId: string) => api<StoreOrder[]>(`/orders/store/${storeId}`),
  detail: (id: string) => api<OrderDetail>(`/orders/${id}`),
  accept: (id: string) => api(`/orders/${id}/accept`, { method: 'POST' }),
  reject: (id: string, reason: string) => api(`/orders/${id}/reject`, { method: 'POST', body: JSON.stringify({ reason }) }),
  ready: (id: string) => api(`/orders/${id}/ready`, { method: 'POST' }),
  deliverOwn: (id: string, otp: string) => api(`/orders/${id}/deliver`, { method: 'POST', body: JSON.stringify({ otp }) }),
};
