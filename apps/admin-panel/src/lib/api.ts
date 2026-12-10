const BASE = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/v1';
export const DEMO = process.env.NEXT_PUBLIC_DEMO === 'true';
const KEY = 'sab_admin_session';

export interface AdminSession { accessToken: string; phone: string; cityId: number; refreshToken?: string }

export function getSession(): AdminSession | null {
  if (DEMO) return { accessToken: 'demo', phone: '+923005555555', cityId: 1 };
  if (typeof window === 'undefined') return null;
  try { const r = localStorage.getItem(KEY); return r ? (JSON.parse(r) as AdminSession) : null; } catch { return null; }
}
export function setSession(s: AdminSession | null) {
  if (s) localStorage.setItem(KEY, JSON.stringify(s)); else localStorage.removeItem(KEY);
}

/**
 * Live logins last 15 minutes; the refresh token (60 days) quietly gets a new one, so a pharmacist or
 * admin isn't thrown out mid-work. Single flight; if another tab already renewed, its token is used.
 */
let renewing: Promise<boolean> | null = null;
function renew(used: string | undefined): Promise<boolean> {
  const s = getSession();
  if (s && s.accessToken !== used) return Promise.resolve(true); // another tab/call already renewed
  if (!s?.refreshToken) return Promise.resolve(false);
  renewing ??= (async () => {
    try {
      const r = await fetch(BASE + '/auth/refresh', {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ refreshToken: s.refreshToken }),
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
  const res = await fetch(BASE + path, {
    ...init,
    headers: { ...(init.body instanceof FormData ? {} : { 'content-type': 'application/json' }), ...(token ? { authorization: `Bearer ${token}` } : {}), ...init.headers },
  });
  const text = await res.text();
  const body = text ? JSON.parse(text) : null;
  if (res.status === 401 && !DEMO && typeof window !== 'undefined' && !path.startsWith('/auth/')) {
    if (!retried && (await renew(token))) return api<T>(path, init, true);
    // Login really expired: back to the login page instead of a red "Unauthorized".
    setSession(null);
    window.location.href = '/login/';
  }
  if (!res.ok) throw new Error(body?.message ? String(body.message) : `HTTP ${res.status}`);
  return body as T;
}
