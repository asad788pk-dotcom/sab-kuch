import { getSession, setSession } from './session';

const BASE = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/v1';
export const DEMO = process.env.NEXT_PUBLIC_DEMO === 'true';

export class ApiError extends Error {
  constructor(public status: number, public body: unknown) {
    super(typeof body === 'object' && body && 'message' in body ? String((body as { message: unknown }).message) : `HTTP ${status}`);
  }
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
  if (!res.ok) throw new ApiError(res.status, body);
  return body as T;
}
