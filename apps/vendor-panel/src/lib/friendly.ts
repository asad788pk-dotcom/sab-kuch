/**
 * Turns what the server (or a broken connection) says into a plain Roman-Urdu line for the person at the counter.
 * Messages the server already writes in Urdu pass through unchanged; English framework text never reaches the screen.
 */
const ENGLISH = /^(validation failed|forbidden|not found|unauthorized|internal server error|bad request|conflict|http \d+|cannot (get|post|put|patch|delete) )/i;

export function friendlyMessage(status: number, body: unknown): string {
  const b = (body && typeof body === 'object' ? body : {}) as { message?: unknown; issues?: { path?: (string | number)[]; message?: string }[] };
  const raw = Array.isArray(b.message) ? b.message.join(', ') : typeof b.message === 'string' ? b.message : '';
  if (/^validation failed/i.test(raw) || (status === 400 && !raw)) {
    const field = b.issues?.[0]?.path?.filter((p) => typeof p === 'string').pop();
    return field ? `Form mein "${field}" theek se bharein.` : 'Form mein kuch ghalat hai. Sab khane theek se bharein.';
  }
  if (raw && !ENGLISH.test(raw)) return raw;
  if (status === 401) return 'Login khatam ho gaya. Dobara login karein.';
  if (status === 403) return 'Is kaam ki ijazat nahi.';
  if (status === 404) return 'Yeh cheez nahi mili. Shayad hata di gayi ya pehle hi badal chuki hai. Safha taaza karein.';
  if (status === 409) return 'Yeh pehle hi badal chuka hai. Safha taaza kar ke dekhein.';
  if (status === 413) return 'File bohat bari hai. Choti file chunein.';
  if (status === 429) return 'Bohat zyada koshishen. Thori der baad dobara karein.';
  if (status >= 500 || status === 0) return 'Server abhi jawab nahi de raha. Thori der baad dobara koshish karein.';
  return 'Kuch ghalat ho gaya. Dobara koshish karein.';
}

/** fetch() itself failed: no internet, server off, or the online link changed. */
export const OFFLINE_MESSAGE = 'Internet ya server se rabta nahi ho saka. Connection check kar ke dobara koshish karein.';

/** Reads a reply that should be JSON; an HTML error page (proxy, tunnel down) becomes null instead of a crash. */
export function parseBody(text: string): unknown {
  if (!text) return null;
  try { return JSON.parse(text); } catch { return { message: '' }; }
}
