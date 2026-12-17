'use client';
import { DEMO_SESSION } from './demo-data';

export type Kind = 'rx' | 'shop' | 'service';

export interface Session {
  accessToken: string;
  storeId: string;        // the business this person is working for right now
  isPharmacist: boolean;  // only registered pharmacists can send a quotation
  phone: string;
  refreshToken?: string;
  /** pharmacy (rx), shop (food, grocery, plastic ...) or service (plumber, electrician ...): picks the menu. */
  kind?: Kind;
  /** The business's own name and type ("Multani Tikka House", "Food"), shown at the top of the menu. */
  storeName?: string;
  typeName?: string;
  /** How many businesses this login has: more than one shows "Change business". */
  storeCount?: number;
}

const KEY = 'sab_vendor_session';
/** Testing: this browser tab keeps its own login, so several shops can be open side by side in one browser. */
const TAB_ONLY = 'sab_vendor_tab_only';
const demo = process.env.NEXT_PUBLIC_DEMO === 'true';

function box(): Storage {
  try { return sessionStorage.getItem(TAB_ONLY) === '1' ? sessionStorage : localStorage; } catch { return localStorage; }
}

/** True when this tab has its own separate login (the "separate account in this tab" tick on the login page). */
export function isTabOnly(): boolean {
  if (typeof window === 'undefined') return false;
  try { return sessionStorage.getItem(TAB_ONLY) === '1'; } catch { return false; }
}

/** Turn the separate login for this tab on or off (on the login page, before logging in). */
export function setTabOnly(on: boolean) {
  try {
    if (on) sessionStorage.setItem(TAB_ONLY, '1');
    else { sessionStorage.removeItem(TAB_ONLY); sessionStorage.removeItem(KEY); }
  } catch { /* private mode: the normal login is used */ }
}

export function getSession(): Session | null {
  if (demo) return DEMO_SESSION;
  if (typeof window === 'undefined') return null;
  try {
    const raw = box().getItem(KEY);
    return raw ? (JSON.parse(raw) as Session) : null;
  } catch {
    return null;
  }
}

export function setSession(s: Session | null) {
  const b = box();
  if (s) b.setItem(KEY, JSON.stringify(s));
  else b.removeItem(KEY);
}

/** Which stores this login may work as a pharmacist for (read from the login token; the server checks it again). */
export function pharmacistStores(token: string): string[] {
  try {
    const part = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    const claims = JSON.parse(atob(part + '='.repeat((4 - (part.length % 4)) % 4))) as { pharmacistStoreIds?: string[] };
    return claims.pharmacistStoreIds ?? [];
  } catch {
    return [];
  }
}
