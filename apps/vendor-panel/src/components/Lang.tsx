'use client';
import { useEffect, useState } from 'react';
import { applyLangToPage, isUrdu, setLang } from '@/lib/lang';

/**
 * The panel is drawn only in the browser, after the saved language is known, so an Urdu user never sees
 * English flash first (and the page the server sends stays the same for everyone).
 */
export function LangGate({ children }: { children: React.ReactNode }) {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    applyLangToPage();
    setReady(true);
  }, []);
  return ready ? <>{children}</> : null;
}

/** "اردو" / "English" switch for the top of every screen. */
export function LangSwitch({ className = '' }: { className?: string }) {
  const ur = isUrdu();
  return (
    <button
      type="button"
      onClick={() => setLang(ur ? 'en' : 'ur')}
      title={ur ? 'زبان بدلیں' : 'Change language'}
      className={`rounded-lg border border-current px-2.5 py-1 text-sm font-semibold ${className}`}
    >
      🌐 {ur ? 'English' : 'اردو'}
    </button>
  );
}
