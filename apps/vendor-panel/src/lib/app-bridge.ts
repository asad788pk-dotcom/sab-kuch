'use client';
/**
 * Inside the SAB KUCH Partner Android app (apps/partner_app) the panel runs in a WebView, which can't open new tabs or
 * download files. The app gives the page a "SKApp" channel instead: these helpers use it when it's there and do the
 * normal browser thing otherwise.
 */
type Channel = { postMessage: (m: string) => void };
const channel = (): Channel | null =>
  typeof window !== 'undefined' ? ((window as unknown as { SKApp?: Channel }).SKApp ?? null) : null;

/** True inside the Android partner app. */
export const inPartnerApp = () => channel() !== null;

/** Opens a page in the phone's browser (app) - e.g. a printable bill, which the browser can print or save as PDF. */
export function openOutside(url: string): boolean {
  const c = channel();
  if (!c) return false;
  c.postMessage(JSON.stringify({ open: new URL(url, window.location.href).href }));
  return true;
}

/** Hands a sheet (CSV text) to the app, which offers Android's share menu (Files, Drive, WhatsApp). */
export function shareSheet(name: string, text: string): boolean {
  const c = channel();
  if (!c) return false;
  c.postMessage(JSON.stringify({ share: { name, text } }));
  return true;
}

/** Asks the app to forget the panel link and show the "panel ka link" screen again. */
export function changeAppLink() {
  channel()?.postMessage(JSON.stringify({ changeLink: true }));
}
