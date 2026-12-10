'use client';
import { DEMO_SESSION } from './demo-data';

export interface Session {
  accessToken: string;
  storeId: string;        // the pharmacy this person is working for
  isPharmacist: boolean;  // only registered pharmacists can send a quotation
  phone: string;
  refreshToken?: string;
}

const KEY = 'sab_vendor_session';
const demo = process.env.NEXT_PUBLIC_DEMO === 'true';

export function getSession(): Session | null {
  if (demo) return DEMO_SESSION;
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as Session) : null;
  } catch {
    return null;
  }
}

export function setSession(s: Session | null) {
  if (s) localStorage.setItem(KEY, JSON.stringify(s));
  else localStorage.removeItem(KEY);
}
