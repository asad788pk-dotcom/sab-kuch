/**
 * Panel language. English is the default; "اردو" at the top turns the whole panel into Urdu (right to left).
 * The choice is kept on this computer / phone, and every request tells the server (x-lang) so its messages match.
 */
export type Lang = 'en' | 'ur';

const KEY = 'sk_lang';
let cached: Lang | null = null;

export function lang(): Lang {
  if (cached) return cached;
  if (typeof window === 'undefined') return 'en';
  try {
    cached = window.localStorage.getItem(KEY) === 'ur' ? 'ur' : 'en';
  } catch {
    cached = 'en';
  }
  return cached;
}

export const isUrdu = (): boolean => lang() === 'ur';

/** The text in the chosen language: tx('Save', 'محفوظ کریں'). */
export function tx(en: string, ur: string): string {
  return lang() === 'ur' ? ur : en;
}

/** Saves the choice and reloads, so every screen, list and message comes back in the new language. */
export function setLang(l: Lang): void {
  try {
    window.localStorage.setItem(KEY, l);
  } catch {
    /* private mode: the switch lasts for this page only */
  }
  // Inside the SAB KUCH partner app (Android), the app's own screens follow the panel.
  const app = (window as unknown as { SKApp?: { postMessage(m: string): void } }).SKApp;
  try {
    app?.postMessage(JSON.stringify({ lang: l }));
  } catch {
    /* not in the app */
  }
  window.location.reload();
}

/** Sets <html lang/dir> so Urdu reads right to left. */
export function applyLangToPage(): void {
  const ur = lang() === 'ur';
  document.documentElement.lang = ur ? 'ur' : 'en';
  document.documentElement.dir = ur ? 'rtl' : 'ltr';
}
