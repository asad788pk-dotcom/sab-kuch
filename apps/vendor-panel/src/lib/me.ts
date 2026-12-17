'use client';
import { api, DEMO } from './api';
import { getSession, pharmacistStores, setSession, type Kind } from './session';
import { tx } from './lang';

export interface BankMasked { method: 'bank' | 'jazzcash' | 'easypaisa' | 'raast'; bank_name: string | null; account_title: string; number_masked: string; checked: boolean; updated_at: string }
export interface MyStore { bank?: BankMasked | null; whatsapp_phone?: string | null; ntn_no?: string | null; timings_text?: string | null; id: string; store_name: string; address: string; is_open: boolean; kyc_status: 'pending' | 'approved' | 'rejected'; kyc_note: string | null; vertical: string;
  vertical_kind?: Kind; vertical_name?: string; vertical_name_ur?: string | null; category_ids?: number[] | null; public_code?: string | null }
/** cnic comes masked (36302-*******-1): never send it back as the CNIC. */
export interface Me { phone: string; full_name: string | null; cnic: string | null; has_cnic?: boolean; father_name?: string | null; alt_phone?: string | null;
  whatsapp_phone?: string | null; role: string; stores: MyStore[] }

export type { Kind };
const OLD_KIND_KEY = 'sab_vendor_kind'; // before Dec 16 the kind sat here; read once for old logins

/** What kind of business the logged-in store is (pharmacy / shop / service): picks the menu and the home page. */
export function storeKind(): Kind {
  if (DEMO || typeof window === 'undefined') return 'rx';
  const s = getSession();
  if (s?.kind) return s.kind;
  const k = localStorage.getItem(OLD_KIND_KEY);
  return k === 'shop' || k === 'service' ? k : 'rx';
}
export const homeFor = (k: Kind) => (k === 'service' ? '/bookings/' : k === 'shop' ? '/orders/' : '/prescriptions/');

export const getMe = () => api<Me>('/me');

/** Type name in the panel's language ("Food", "کھانا"). */
export const typeNameOf = (st: MyStore) => tx(st.vertical_name ?? '', st.vertical_name_ur || st.vertical_name || '');

/** Work as this business from now on (this tab, or this device): its own menu, orders and jobs only. */
export function workAs(st: MyStore, count: number) {
  const s = getSession();
  if (!s) return;
  const kind: Kind = st.vertical_kind ?? 'rx';
  setSession({ ...s, storeId: st.id, kind, storeName: st.store_name, typeName: typeNameOf(st), storeCount: count,
    isPharmacist: pharmacistStores(s.accessToken).includes(st.id) });
  try { localStorage.removeItem(OLD_KIND_KEY); } catch { /* ignore */ }
}

/** After login: one business goes straight to its own home page, several show the "which business?" list. */
export async function afterLogin() {
  const me = await getMe();
  const s = getSession();
  if (!s) return;
  if (me.stores.length > 1) { setSession({ ...s, storeId: '', kind: undefined, storeCount: me.stores.length }); window.location.href = '/choose/'; return; }
  const st = me.stores[0];
  if (!st) { window.location.href = '/register/'; return; }
  workAs(st, 1);
  window.location.href = st.kyc_status === 'approved' ? homeFor(st.vertical_kind ?? 'rx') : '/register/';
}

/**
 * Every page calls this once: a store that is not approved yet (or no store at all) goes to the
 * sign-up / waiting page, a login with several businesses and none picked goes to the list, and a
 * page of another type (a plumber on the prescriptions page) sends the person to their own home page.
 */
export async function requireApprovedStore(only?: Kind[]): Promise<boolean> {
  if (DEMO) return true;
  const s = getSession();
  if (!s) return false;
  try {
    const me = await getMe();
    if (!s.storeId && me.stores.length > 1) { window.location.href = '/choose/'; return false; }
    const store = me.stores.find((x) => x.id === s.storeId);
    if (!store || store.kyc_status !== 'approved') {
      window.location.href = me.stores.length > 1 ? '/choose/' : '/register/';
      return false;
    }
    const kind = store.vertical_kind ?? 'rx';
    // Keep the menu right even if the office changed this business's type.
    if (s.kind !== kind || s.storeName !== store.store_name || s.storeCount !== me.stores.length) workAs(store, me.stores.length);
    if (only && !only.includes(kind)) { window.location.href = homeFor(kind); return false; }
  } catch { /* offline: let the page show its own error */ }
  return true;
}
