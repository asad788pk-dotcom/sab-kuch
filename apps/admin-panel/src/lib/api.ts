import { friendlyMessage, OFFLINE_MESSAGE, parseBody } from './friendly';

import { lang } from '@/lib/lang';
const BASE = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/v1';
export const DEMO = process.env.NEXT_PUBLIC_DEMO === 'true';

/** Server file links ('/v1/files/...', '/v1/bill/...') point at the API, not this panel. */
export function fileUrl(u: string): string {
  return u.startsWith('/') ? BASE.replace(/\/v1\/?$/, '') + u : u;
}
const KEY = 'sab_admin_session';

export interface AdminSession {
  accessToken: string; phone: string; cityId: number; refreshToken?: string;
  /** Staff role and what it may do (from the API; the API checks every call again). */
  role?: string; perms?: string[]; name?: string | null;
}

const ALL_PERMS = ['dashboard.view', 'orders.view', 'orders.act', 'rx.view', 'people.view', 'people.edit', 'kyc.decide', 'users.block',
  'settings.manage', 'zones.manage', 'finance.view', 'finance.act', 'audit.view', 'staff.manage', 'commission.manage', 'ledger.view',
  'tickets.view', 'tickets.act', 'export.run', 'integrations.manage', 'bank.view'];

export function getSession(): AdminSession | null {
  if (DEMO) return { accessToken: 'demo', phone: '+923005555555', cityId: 1, role: 'super_admin', perms: ALL_PERMS, name: 'Demo owner' };
  if (typeof window === 'undefined') return null;
  try { const r = localStorage.getItem(KEY); return r ? (JSON.parse(r) as AdminSession) : null; } catch { return null; }
}
/** May this login use a screen / button? (Hides what the role can't do; the API refuses it anyway.) */
export function hasPerm(p: string): boolean {
  return !!getSession()?.perms?.includes(p);
}

export function setSession(s: AdminSession | null) {
  if (s) localStorage.setItem(KEY, JSON.stringify(s)); else localStorage.removeItem(KEY);
}

/**
 * Staff logins last 10 minutes and are renewed quietly while someone works; after 30 idle minutes (or 12 hours
 * in all) the API refuses to renew and the login page opens. Single flight; if another tab already renewed, its token is used.
 */
let renewing: Promise<boolean> | null = null;
function renew(used: string | undefined): Promise<boolean> {
  const s = getSession();
  if (s && s.accessToken !== used) return Promise.resolve(true); // another tab/call already renewed
  if (!s?.refreshToken) return Promise.resolve(false);
  renewing ??= (async () => {
    try {
      const r = await fetch(BASE + '/auth/refresh', {
        method: 'POST', headers: { 'content-type': 'application/json', 'x-lang': lang() }, body: JSON.stringify({ refreshToken: s.refreshToken }),
      });
      if (!r.ok) return getSession()?.accessToken !== used;
      const t = (await r.json()) as { accessToken: string; refreshToken: string };
      setSession({ ...s, accessToken: t.accessToken, refreshToken: t.refreshToken });
      return true;
    } catch {
      return false;
    } finally {
      setTimeout(() => { renewing = null; }, 0);
    }
  })();
  return renewing;
}

export async function api<T>(path: string, init: RequestInit = {}, retried = false): Promise<T> {
  const token = getSession()?.accessToken;
  let res: Response;
  try {
    res = await fetch(BASE + path, {
      ...init,
      headers: { ...(init.body instanceof FormData ? {} : { 'content-type': 'application/json' }), ...(token ? { authorization: `Bearer ${token}` } : {}), 'x-lang': lang(), ...init.headers },
    });
  } catch {
    throw new Error(OFFLINE_MESSAGE);
  }
  const body = parseBody(await res.text().catch(() => '')) as any;
  if (res.status === 401 && !DEMO && typeof window !== 'undefined' && !path.startsWith('/auth/') && !path.startsWith('/staff/login') && !path.startsWith('/staff/setup')) {
    if (!retried && (await renew(token))) return api<T>(path, init, true);
    // Login really expired: back to the login page instead of a red "Unauthorized".
    setSession(null);
    window.location.href = '/login/';
  }
  if (!res.ok) throw Object.assign(new Error(friendlyMessage(res.status, body)), { status: res.status, body });
  return body as T;
}
