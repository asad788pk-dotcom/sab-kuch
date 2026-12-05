'use client';
import { OrdersBoard } from '@/components/OrdersBoard';
import { DEMO } from '@/lib/api';
// Live order board (order.new / order.status over socket): accept / reject / packed / own-rider delivery.
export default function OrdersPage() {
  if (DEMO) return <main className="p-6"><h1 className="text-xl font-semibold">Orders (demo mein nahi)</h1></main>;
  return <OrdersBoard />;
}
