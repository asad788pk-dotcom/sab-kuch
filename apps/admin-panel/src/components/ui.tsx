'use client';
export function Pill({ tone = 'mut', children }: { tone?: 'ok' | 'warn' | 'bad' | 'brand' | 'mut'; children: React.ReactNode }) {
  const c = { ok: 'bg-okbg text-ok', warn: 'bg-warnbg text-warn', bad: 'bg-red-50 text-red-700', brand: 'bg-brand/10 text-brand', mut: 'bg-black/5 text-black/60' }[tone];
  return <span className={`inline-block whitespace-nowrap rounded-full px-2.5 py-0.5 text-[13px] font-semibold ${c}`}>{children}</span>;
}

export function Toggle({ on, onChange, label, disabled }: { on: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <button role="switch" aria-checked={on} aria-label={label} disabled={disabled} onClick={() => onChange(!on)}
      className={`relative h-8 w-14 shrink-0 rounded-full transition disabled:opacity-40 ${on ? 'bg-ok' : 'bg-black/20'}`}>
      <span className={`absolute top-1 h-6 w-6 rounded-full bg-white shadow transition-all ${on ? 'left-7' : 'left-1'}`} />
    </button>
  );
}

export function Panel({ title, right, children, className = '' }: { title?: string; right?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section className={`min-w-0 rounded-2xl border border-line bg-white p-4 ${className}`}>
      {(title || right) && (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          {title && <h2 className="text-lg font-bold">{title}</h2>}
          {right}
        </div>
      )}
      {children}
    </section>
  );
}

export function Table({ head, children }: { head: string[]; children: React.ReactNode }) {
  return (
    <div className="overflow-x-auto">
      <table className="rtable w-full min-w-[640px] border-collapse text-[15px]">
        <thead><tr>{head.map((h, i) => <th key={i} className="border-b border-line px-2 py-2 text-left text-sm font-semibold text-black/55">{h}</th>)}</tr></thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

export const td = 'border-b border-line px-2 py-2.5 align-middle';

/** A centred dialog over the page (closes with its own buttons only, so a half-filled form isn't lost). */
export function Modal({ title, children, wide }: { title: string; children: React.ReactNode; wide?: boolean }) {
  return (
    <div role="dialog" aria-modal="true" aria-label={title} className="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-black/50 p-4">
      <div className={`my-6 w-full ${wide ? 'max-w-3xl' : 'max-w-md'} rounded-2xl bg-white p-5`}>
        <h2 className="text-xl font-bold">{title}</h2>
        <div className="mt-3">{children}</div>
      </div>
    </div>
  );
}

/** Label + input/select/textarea with an optional hint under it. */
export function Field({ label, hint, children, className = '' }: { label: string; hint?: string; children: React.ReactNode; className?: string }) {
  return (
    <label className={`block ${className}`}>
      <span className="block text-[15px] font-semibold">{label}</span>
      <span className="mt-1 block">{children}</span>
      {hint && <span className="mt-1 block text-sm text-black/50">{hint}</span>}
    </label>
  );
}
export const inputCls = 'h-11 w-full rounded-xl border border-line bg-white px-3';
export const btn = 'h-11 rounded-xl border border-line px-4 font-semibold disabled:opacity-40';
export const btnMain = 'h-11 rounded-xl bg-plum px-4 font-bold text-white disabled:opacity-40';
