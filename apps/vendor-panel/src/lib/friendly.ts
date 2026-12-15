import { tx } from '@/lib/lang';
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
    return field ? tx(`Please fill in "${field}" correctly.`, `فارم میں "${field}" ٹھیک سے بھریں۔`) : tx('Something in the form is wrong. Please fill in every field correctly.', 'فارم میں کچھ غلط ہے۔ سب خانے ٹھیک سے بھریں۔');
  }
  if (raw && !ENGLISH.test(raw)) return raw;
  if (status === 401) return tx('Your login has expired. Please log in again.', 'لاگ اِن ختم ہو گیا۔ دوبارہ لاگ اِن کریں۔');
  if (status === 403) return tx('You don\'t have permission for this.', 'اس کام کی اجازت نہیں۔');
  if (status === 404) return tx('This was not found. It may have been removed or already changed. Refresh the page.', 'یہ چیز نہیں ملی۔ شاید ہٹا دی گئی یا پہلے ہی بدل چکی ہے۔ صفحہ تازہ کریں۔');
  if (status === 409) return tx('This has already changed. Refresh the page and look again.', 'یہ پہلے ہی بدل چکا ہے۔ صفحہ تازہ کر کے دیکھیں۔');
  if (status === 413) return tx('The file is too large. Choose a smaller file.', 'فائل بہت بڑی ہے۔ چھوٹی فائل چنیں۔');
  if (status === 429) return tx('Too many tries. Try again a little later.', 'بہت زیادہ کوششیں۔ تھوڑی دیر بعد دوبارہ کریں۔');
  if (status >= 500 || status === 0) return tx('The server is not responding right now. Try again a little later.', 'سرور ابھی جواب نہیں دے رہا۔ تھوڑی دیر بعد دوبارہ کوشش کریں۔');
  return tx('Something went wrong. Please try again.', 'کچھ غلط ہو گیا۔ دوبارہ کوشش کریں۔');
}

/** fetch() itself failed: no internet, server off, or the online link changed. */
export const OFFLINE_MESSAGE = tx('Could not reach the internet or the server. Check the connection and try again.', 'انٹرنیٹ یا سرور سے رابطہ نہیں ہو سکا۔ کنکشن چیک کر کے دوبارہ کوشش کریں۔');

/** Reads a reply that should be JSON; an HTML error page (proxy, tunnel down) becomes null instead of a crash. */
export function parseBody(text: string): unknown {
  if (!text) return null;
  try { return JSON.parse(text); } catch { return { message: '' }; }
}
