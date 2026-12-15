import { friendlyMessage, OFFLINE_MESSAGE, parseBody } from './friendly';
import { getSession, setSession } from './session';
import { lang } from './lang';

const BASE = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/v1';
export const DEMO = process.env.NEXT_PUBLIC_DEMO === 'true';

/** Server file links (Rx photos) may come as '/v1/files/...': point them at the API, not this panel. */
export function fileUrl(u: string): string {
  return u.startsWith('/') ? BASE.replace(/\/v1\/?$/, '') + u : u;
}

export class ApiError extends Error {
  constructor(public status: number, public body: unknown) {
    super(friendlyMessage(status, body));
  }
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
  let res: Response;
  try {
    res = await fetch(BASE + path, {
      ...init,
      // FormData (photos, voice messages) sets its own multipart content-type.
      headers: { ...(init.body instanceof FormData ? {} : { 'content-type': 'application/json' }), ...(token ? { authorization: `Bearer ${token}` } : {}), 'x-lang': lang(), ...init.headers },
    });
  } catch {
    throw new ApiError(0, { message: OFFLINE_MESSAGE });
  }
  const body = parseBody(await res.text().catch(() => '')) as any;
  if (res.status === 401 && !DEMO && typeof window !== 'undefined' && !path.startsWith('/auth/')) {
    if (!retried && (await renew(token))) return api<T>(path, init, true);
    // Login really expired: back to the login page instead of a red "Unauthorized".
    setSession(null);
    window.location.href = '/login/';
  }
  if (!res.ok) throw new ApiError(res.status, body);
  return body as T;
}
