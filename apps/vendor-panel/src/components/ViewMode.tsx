'use client';
import { useEffect, useState } from 'react';
import { changeAppLink, inPartnerApp } from '@/lib/app-bridge';
import { tx } from '@/lib/lang';

/**
 * "Mobile view" or "Computer view" on a phone. Mobile view (the default) fits the panel to the phone screen; computer
 * view shows the full wide layout, which the shop can zoom and scroll, like a computer screen. The choice is kept on
 * this phone. A computer always shows the wide layout and gets no switch.
 */
const KEY = 'sk.viewMode';
type Mode = 'mobile' | 'computer';
const isPhone = () => typeof window !== 'undefined' && Math.min(window.screen.width, window.screen.height) < 768;
const saved = (): Mode => { try { return localStorage.getItem(KEY) === 'computer' ? 'computer' : 'mobile'; } catch { return 'mobile'; } };

function apply(mode: Mode) {
  const content = mode === 'computer' ? 'width=1100' : 'width=device-width, initial-scale=1';
  const tags = document.querySelectorAll<HTMLMetaElement>('meta[name="viewport"]');
  if (!tags.length) { const m = document.createElement('meta'); m.name = 'viewport'; m.content = content; document.head.appendChild(m); return; }
  tags.forEach((m) => { if (m.content !== content) m.content = content; });
}

/** Puts back the shop's choice when any page opens (in the root layout). */
export function ViewModeApply() {
  useEffect(() => { if (isPhone() && saved() === 'computer') apply('computer'); }, []);
  return null;
}

/** The switch itself, shown only on a phone (in the menu bar). */
export function ViewSwitch({ dark = false }: { dark?: boolean }) {
  const [mode, setMode] = useState<Mode | null>(null);
  useEffect(() => { if (isPhone()) setMode(saved()); }, []);
  if (!mode) return null;
  const pick = (m: Mode) => { try { localStorage.setItem(KEY, m); } catch { /* private mode: only this visit */ } setMode(m); apply(m); };
  const btn = (m: Mode, label: string) => (
    <button type="button" aria-pressed={mode === m} onClick={() => pick(m)}
      className={`min-h-9 flex-1 rounded-lg px-3 text-sm font-semibold ${mode === m ? (dark ? 'bg-white text-plum' : 'bg-plum text-white') : (dark ? 'text-white/80' : 'text-black/70')}`}>{label}</button>
  );
  return (
    <div role="group" aria-label={tx('Screen layout', 'اسکرین کا انداز')} className={`flex gap-1 rounded-xl p-1 ${dark ? 'bg-white/10' : 'border border-line bg-white'}`}>
      {btn('mobile', tx('📱 Mobile view', '📱 موبائل ویو'))}{btn('computer', tx('🖥 Computer view', '🖥 کمپیوٹر ویو'))}
    </div>
  );
}

/** Inside the Android partner app only: go back to the "panel ka link" screen (new test link, or another server). */
export function AppLinkButton() {
  const [show, setShow] = useState(false);
  useEffect(() => { setShow(inPartnerApp()); }, []);
  if (!show) return null;
  return <button type="button" className="min-h-9 text-sm text-white/75 underline" onClick={() => { if (window.confirm(tx('Change the panel link in the app?', 'ایپ میں پینل کا لنک بدلیں؟'))) changeAppLink(); }}>{tx('App: change panel link', 'ایپ: پینل کا لنک بدلیں')}</button>;
}
