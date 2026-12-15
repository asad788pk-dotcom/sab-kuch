'use client';
import { OrdersBoard } from '@/components/OrdersBoard';
import { DEMO } from '@/lib/api';
import { tx } from '@/lib/lang';
// Live order board (order.new / order.status over socket): accept / reject / packed / own-rider delivery.
export default function OrdersPage() {
  if (DEMO) return <main className="p-6"><h1 className="text-xl font-semibold">{tx('Orders (not in demo)', 'آرڈر (ڈیمو میں نہیں)')}</h1></main>;
  return <OrdersBoard />;
}
