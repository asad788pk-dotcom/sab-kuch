'use client';
import { api, DEMO } from './api';
import { getSession } from './session';

export interface MyStore { id: string; store_name: string; address: string; is_open: boolean; kyc_status: 'pending' | 'approved' | 'rejected'; kyc_note: string | null; vertical: string }
export interface Me { phone: string; full_name: string | null; cnic: string | null; role: string; stores: MyStore[] }

export const getMe = () => api<Me>('/me');

/**
 * Pharmacy pages call this once: a store that is not approved yet (or no store at all)
 * goes to the sign-up / waiting page instead of an empty inbox.
 */
export async function requireApprovedStore(): Promise<boolean> {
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
  } catch { /* offline: let the page show its own error */ }
  return true;
}
