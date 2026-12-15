import { AsyncLocalStorage } from 'node:async_hooks';

/**
 * Language of the current request: English by default, Urdu when the app or
 * panel sends `X-Lang: ur` (or `?lang=ur` on pages opened in a browser).
 */
export type Lang = 'en' | 'ur';

const store = new AsyncLocalStorage<Lang>();
/** English text -> Urdu text, for messages built when the server starts (zod rules, constants). */
const dictionary = new Map<string, string>();

export function langFrom(header?: string | string[], query?: unknown): Lang {
  const q = typeof query === 'string' ? query.toLowerCase() : '';
  if (q === 'ur' || q === 'en') return q;
  const h = (Array.isArray(header) ? header[0] : header ?? '').toLowerCase();
  return h.startsWith('ur') ? 'ur' : 'en';
}

/** Run the rest of the request in the given language. */
export function runInLang<T>(lang: Lang, fn: () => T): T {
  return store.run(lang, fn);
}

export function currentLang(): Lang {
  return store.getStore() ?? 'en';
}

/**
 * Pick the text for the current request's language. Outside a request (module
 * level) the English text is kept and the pair is remembered, so the error
 * filter can still show it in Urdu.
 */
export function t(en: string, ur: string): string {
  const lang = store.getStore();
  if (!lang) {
    if (!dictionary.has(en)) dictionary.set(en, ur);
    return en;
  }
  return lang === 'ur' ? ur : en;
}

/** Urdu for a message made earlier in English (exact match), else the message itself. */
export function translate(msg: string, lang: Lang = currentLang()): string {
  return lang === 'ur' ? dictionary.get(msg) ?? msg : msg;
}

/** Express middleware: read X-Lang / Accept-Language / ?lang= and keep it for this request. */
export function langMiddleware(
  req: { headers: Record<string, string | string[] | undefined>; query?: Record<string, unknown>; url?: string },
  _res: unknown,
  next: () => void,
) {
  const header = req.headers['x-lang'] ?? req.headers['accept-language'];
  let q: unknown = req.query?.lang;
  if (q === undefined && req.url && req.url.includes('lang=')) {
    q = new URLSearchParams(req.url.split('?')[1] ?? '').get('lang') ?? undefined;
  }
  store.run(langFrom(header as string | undefined, q), next);
}

t('Validation failed', 'بھری گئی معلومات درست نہیں');

/** The same as t(), as a quoted SQL text literal (only for fixed labels written here, never for user input). */
export function tSql(en: string, ur: string): string {
  return `'${t(en, ur).replace(/'/g, "''")}'`;
}
