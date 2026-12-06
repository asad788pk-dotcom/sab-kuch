const BASE = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/v1';
export const DEMO = process.env.NEXT_PUBLIC_DEMO === 'true';
const KEY = 'sab_admin_session';

export interface AdminSession { accessToken: string; phone: string; cityId: number }

export function getSession(): AdminSession | null {
  if (DEMO) return { accessToken: 'demo', phone: '+923005555555', cityId: 1 };
  if (typeof window === 'undefined') return null;
  try { const r = localStorage.getItem(KEY); return r ? (JSON.parse(r) as AdminSession) : null; } catch { return null; }
}
export function setSession(s: AdminSession | null) {
  if (s) localStorage.setItem(KEY, JSON.stringify(s)); else localStorage.removeItem(KEY);
}

export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getSession()?.accessToken;
  const res = await fetch(BASE + path, {
    ...init,
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}), ...init.headers },
  });
  const text = await res.text();
  const body = text ? JSON.parse(text) : null;
  if (res.status === 401 && !DEMO && typeof window !== 'undefined') {
    // Login expired: back to the login page instead of a red "Unauthorized".
    setSession(null);
    window.location.href = '/login/';
  }
  if (!res.ok) throw new Error(body?.message ? String(body.message) : `HTTP ${res.status}`);
  return body as T;
}
