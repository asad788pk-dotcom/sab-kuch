'use client';
import { useEffect, useState } from 'react';
import { api, DEMO } from '@/lib/api';
import { getMe, type MyStore } from '@/lib/me';
import { getSession } from '@/lib/session';
import { tx } from '@/lib/lang';

/**
 * "Dukaan khuli hai / band hai": only open, approved pharmacies get new prescriptions.
 * A newly approved pharmacy starts closed, so this is the first thing they switch on.
 */
export function OpenSwitch() {
  const [store, setStore] = useState<MyStore | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (DEMO) return;
    const s = getSession();
    getMe().then((me) => setStore(me.stores.find((x) => x.id === s?.storeId) ?? null)).catch(() => {});
  }, []);
  if (!store) return null;
  async function flip() {
    if (!store) return;
    setBusy(true);
    try {
      await api(`/stores/${store.id}/open`, { method: 'PATCH', body: JSON.stringify({ isOpen: !store.is_open }) });
      setStore({ ...store, is_open: !store.is_open });
    } finally { setBusy(false); }
  }
  return (
    <div className="mx-3 mb-3 rounded-xl bg-white/10 p-3">
      <div className="text-sm font-semibold text-white">{store.store_name}</div>
      <button onClick={flip} disabled={busy} role="switch" aria-checked={store.is_open}
        className={`mt-2 h-10 w-full rounded-lg text-sm font-bold ${store.is_open ? 'bg-ok text-white' : 'bg-white text-plum'}`}>
        {store.is_open ? tx('● Shop is open', '● دکان کھلی ہے') : tx('Open shop', 'دکان کھولیں')}
      </button>
      {!store.is_open && <p className="mt-1 text-[12px] text-white/70">{tx('A closed shop gets no new prescriptions.', 'بند دکان کو نئے نسخے نہیں ملتے۔')}</p>}
    </div>
  );
}
