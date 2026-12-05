'use client';
import { DEMO } from '@/lib/api';

const NAV = [
  { label: 'Nuskhay (Rx)', href: '#', active: true },
  { label: 'Orders', soon: true },
  { label: 'Catalog', soon: true },
  { label: 'Wallet', soon: true },
  { label: 'Settings', soon: true },
];

export function Shell({ storeName, children, onLogout }: { storeName: string; children: React.ReactNode; onLogout?: () => void }) {
  return (
    <div className="min-h-screen md:grid md:grid-cols-[220px_minmax(0,1fr)]">
      <aside className="bg-plum text-white md:min-h-screen">
        <div className="px-5 py-4 md:py-6">
          <div className="text-2xl font-extrabold tracking-tight">SAB KUCH</div>
          <div className="text-sm text-white/70">Pharmacy partner panel</div>
        </div>
        <nav className="flex gap-1 overflow-x-auto px-3 pb-3 md:flex-col md:pb-6">
          {NAV.map((n) => (
            <span
              key={n.label}
              className={`flex shrink-0 items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-[15px] ${n.active ? 'bg-white text-plum font-semibold' : 'text-white/60'}`}
            >
              {n.label}
              {n.soon && <span className="rounded-full bg-white/10 px-2 py-0.5 text-[12px]">jald</span>}
            </span>
          ))}
        </nav>
        <div className="hidden px-5 text-sm text-white/70 md:block">
          <div className="font-semibold text-white">{storeName}</div>
          {DEMO ? <div className="mt-1">Demo mode · sample data</div> : onLogout && <button className="mt-2 underline" onClick={onLogout}>Logout</button>}
        </div>
      </aside>
      <div className="min-w-0">{children}</div>
    </div>
  );
}
