'use client';
import { api, DEMO } from './api';
import { getSession } from './session';

export interface BankMasked { method: 'bank' | 'jazzcash' | 'easypaisa' | 'raast'; bank_name: string | null; account_title: string; number_masked: string; checked: boolean; updated_at: string }
export interface MyStore { bank?: BankMasked | null; whatsapp_phone?: string | null; ntn_no?: string | null; timings_text?: string | null; id: string; store_name: string; address: string; is_open: boolean; kyc_status: 'pending' | 'approved' | 'rejected'; kyc_note: string | null; vertical: string;
  vertical_kind?: Kind; vertical_name?: string; vertical_name_ur?: string | null; category_ids?: number[] | null; public_code?: string | null }
/** cnic comes masked (36302-*******-1): never send it back as the CNIC. */
export interface Me { phone: string; full_name: string | null; cnic: string | null; has_cnic?: boolean; father_name?: string | null; alt_phone?: string | null;
  whatsapp_phone?: string | null; role: string; stores: MyStore[] }

export type Kind = 'rx' | 'shop' | 'service';
const KIND_KEY = 'sab_vendor_kind';
/** What kind of business the logged-in store is (pharmacy / shop / service): picks the menu and the home page. */
export function storeKind(): Kind {
  if (DEMO || typeof window === 'undefined') return 'rx';
  const k = localStorage.getItem(KIND_KEY);
  return k === 'shop' || k === 'service' ? k : 'rx';
}
export const homeFor = (k: Kind) => (k === 'service' ? '/bookings/' : k === 'shop' ? '/orders/' : '/prescriptions/');

export const getMe = () => api<Me>('/me');

/**
 * Pharmacy pages call this once: a store that is not approved yet (or no store at all)
 * goes to the sign-up / waiting page instead of an empty inbox.
 */
export async function requireApprovedStore(only?: Kind[]): Promise<boolean> {
  if (DEMO) return true;
  const s = getSession();
  if (!s) return false;
  try {
    const me = await getMe();
    const store = me.stores.find((x) => x.id === s.storeId);
    if (!store || store.kyc_status !== 'approved') {
      window.location.href = '/register/';
      return false;
    }
    const kind = store.vertical_kind ?? 'rx';
    localStorage.setItem(KIND_KEY, kind);
    // A plumber or a grocery shop opening a pharmacy page goes to its own home page.
    if (only && !only.includes(kind)) { window.location.href = homeFor(kind); return false; }
  } catch { /* offline: let the page show its own error */ }
  return true;
}
