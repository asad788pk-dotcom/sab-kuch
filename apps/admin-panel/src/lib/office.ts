import { api, DEMO, getSession } from './api';
import { lang, tx } from '@/lib/lang';

/** Back office: commission form, ledgers, complaints, sheets, outside services. Loose row types: the server decides the columns. */
export type Row = Record<string, any>;
const BASE = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/v1';
const qs = (o: Record<string, string | undefined>) => {
  const e = Object.entries(o).filter(([, v]) => v);
  return e.length ? '?' + e.map(([k, v]) => `${k}=${encodeURIComponent(v!)}`).join('&') : '';
};
const post = <T = Row>(path: string, b: unknown) => api<T>(path, { method: 'POST', body: JSON.stringify(b) });
const patch = <T = Row>(path: string, b: unknown) => api<T>(path, { method: 'PATCH', body: JSON.stringify(b) });
const empty = <T>(v: T) => Promise.resolve(v);

export interface Period { from?: string; to?: string }

/** Download a sheet (CSV opens in Excel). Needs the login token, so it goes through fetch, not a plain link. */
export async function downloadSheet(path: string, fallbackName: string) {
  if (DEMO) { window.alert(tx('Demo mode: sheets aren\'t made.', 'ڈیمو موڈ: شیٹ نہیں بنتی۔')); return; }
  const res = await fetch(BASE + path, { headers: { authorization: `Bearer ${getSession()?.accessToken ?? ''}`, 'x-lang': lang() } });
  if (!res.ok) {
    let m = `HTTP ${res.status}`;
    try { m = (await res.json()).message ?? m; } catch { /* not json */ }
    throw new Error(String(m));
  }
  const name = /filename="?([^"]+)"?/.exec(res.headers.get('content-disposition') ?? '')?.[1] ?? `${fallbackName}.csv`;
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement('a');
  a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export const office = {
  // Commission form
  commission: (storeId?: string): Promise<{ types: Row[]; plans: Row[] }> =>
    DEMO ? empty({ types: [], plans: [] }) : api(`/admin/commission${qs({ storeId })}`),
  commissionPreview: (storeId: string, amount: number): Promise<Row> => api(`/admin/commission/preview${qs({ storeId, amount: String(amount) })}`),
  addPlan: (b: Row) => post('/admin/commission/plans', b),
  endPlan: (id: number, action: 'end_now' | 'switch_off') => patch(`/admin/commission/plans/${id}`, { action }),
  commissionReport: (p: Period): Promise<Row> => api(`/admin/commission/report${qs({ ...p })}`),
  terms: (): Promise<Row> => (DEMO ? empty({ versions: [], businesses: 0, on_current: 0 }) : api('/admin/terms')),
  publishTerms: (b: { title: string; bodyUr: string; bodyEn: string; note?: string }) => post('/admin/terms', b),
  commissionReportPath: (p: Period) => `/admin/commission/report${qs({ ...p, format: 'csv' })}`,

  // Ledgers
  riders: (p: Period): Promise<Row> => (DEMO ? empty({ riders: [] }) : api(`/admin/ledgers/riders${qs({ ...p })}`)),
  riderLedger: (id: string, p: Period): Promise<Row> => api(`/admin/ledgers/riders/${id}${qs({ ...p })}`),
  stores: (p: Period): Promise<Row> => (DEMO ? empty({ stores: [] }) : api(`/admin/ledgers/stores${qs({ ...p })}`)),
  storeLedger: (id: string, p: Period): Promise<Row> => api(`/admin/ledgers/stores/${id}${qs({ ...p })}`),
  sheetPath: (base: string, p: Period) => `${base}${qs({ ...p, format: 'csv' })}`,
  trail: (orderId: string): Promise<Row> => api(`/admin/orders/${orderId}/trail`),
  collections: (): Promise<{ owed: Row[]; total: number; recent: Row[] }> =>
    DEMO ? empty({ owed: [], total: 0, recent: [] }) : api('/admin/collections'),
  collect: (b: { storeId: string; amount: number; method: string; referenceNo?: string; note?: string }) => post('/admin/collections', b),

  // Complaints
  tickets: (f: { status?: string; mine?: string; q?: string; party?: string }): Promise<Row> =>
    DEMO ? empty({ tickets: [], counts: {}, staff: [], categories: [], priorities: [], statuses: [] }) : api(`/admin/tickets${qs(f)}`),
  ticket: (id: string): Promise<Row> => api(`/admin/tickets/${id}`),
  addTicket: (b: Row) => post('/admin/tickets', b),
  editTicket: (id: string, b: Row) => patch(`/admin/tickets/${id}`, b),
  ticketNote: (id: string, body: string, internal: boolean) => post(`/admin/tickets/${id}/events`, { body, internal }),
  dial: (id: string, who: string): Promise<{ dial: string | null }> => post(`/admin/tickets/${id}/dial`, { who }),

  // Sheets
  exportPath: (kind: string, p: Period) => `/admin/export/${kind}${qs({ ...p })}`,
  personFile: (userId: string): Promise<Row> => api(`/admin/people/${userId}/file`),
  personFilePath: (userId: string) => `/admin/people/${userId}/file?format=csv`,

  // Outside services (email / Facebook ...)
  integrations: (): Promise<{ integrations: Row[]; events: string[]; recent: Row[] }> =>
    DEMO ? empty({ integrations: [], events: [], recent: [] }) : api('/admin/integrations'),
  setIntegration: (key: string, b: { enabled?: boolean; events?: string[]; config?: Record<string, string> }) => patch(`/admin/integrations/${key}`, b),
};

export const pkTime = (v?: string | null) =>
  v ? new Date(v).toLocaleString('en-PK', { timeZone: 'Asia/Karachi', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '—';
export const today = () => new Date(Date.now() + 5 * 3600_000).toISOString().slice(0, 10);
/** The same day n months after a YYYY-MM-DD date (31 Aug + 6 months = 28 Feb). */
export const addMonths = (d: string, n: number) => {
  const [y, m, day] = d.split('-').map(Number);
  const last = new Date(Date.UTC(y, m - 1 + n + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m - 1 + n, Math.min(day, last))).toISOString().slice(0, 10);
};
export const daysAgo = (n: number) => new Date(Date.now() + 5 * 3600_000 - n * 86400_000).toISOString().slice(0, 10);
