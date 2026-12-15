'use client';
import { useEffect, useState } from 'react';
import { adminApi, type FeedbackRow, type FeedbackList } from '@/lib/admin';
import { Panel, Pill } from './ui';
import { tx } from '@/lib/lang';

const APP: Record<string, string> = { customer: tx('Customer app', 'کسٹمر ایپ'), rider: tx('Rider app', 'رائیڈر ایپ'), pharmacy: tx('Pharmacy panel', 'فارمیسی پینل'), admin: tx('Admin panel', 'ایڈمن پینل'), other: tx('Other', 'کچھ اور') };
const SEV: Record<FeedbackRow['severity'], { label: string; tone: 'bad' | 'warn' | 'mut' }> = {
  stop: { label: tx('Work stopped', 'کام رک گیا'), tone: 'bad' }, wrong: { label: tx('Wrong result', 'غلط نتیجہ'), tone: 'warn' }, small: { label: tx('Minor', 'چھوٹی بات'), tone: 'mut' },
};
const STATUS: { id: FeedbackRow['status'] | ''; label: string }[] = [
  { id: 'new', label: tx('New', 'نئی') }, { id: 'seen', label: tx('Seen', 'دیکھ لی') }, { id: 'fixed', label: tx('Fixed', 'ٹھیک ہو گئی') }, { id: 'not_a_bug', label: tx('Not a problem', 'مسئلہ نہیں') }, { id: '', label: tx('All', 'سب') },
];

/** Problems testers sent from the test start page. Mark each one so nothing is lost before the launch. */
export function Feedback() {
  const [filter, setFilter] = useState<FeedbackRow['status'] | ''>('new');
  const [data, setData] = useState<FeedbackList | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const load = () => adminApi.feedback(filter || undefined).then(setData).catch((e: Error) => setErr(e.message));
  useEffect(() => { void load(); }, [filter]);

  const mark = async (r: FeedbackRow, status: FeedbackRow['status']) => {
    const note = status === 'fixed' || status === 'not_a_bug' ? (window.prompt(tx('Short note (can be left empty):', 'چھوٹا سا نوٹ (خالی بھی چھوڑ سکتے ہیں):'), r.owner_note ?? '') ?? undefined) : undefined;
    try { await adminApi.updateFeedback(r.id, { status, note }); await load(); } catch (e) { setErr((e as Error).message); }
  };

  return (
    <Panel title={tx('Tester reports', 'ٹیسٹر کی شکایات')}
      right={<div className="flex flex-wrap gap-1">{STATUS.map((s) => (
        <button key={s.id} onClick={() => setFilter(s.id)}
          className={`rounded-lg px-3 py-1.5 text-sm ${filter === s.id ? 'bg-plum font-semibold text-white' : 'border border-line'}`}>
          {s.label}{s.id && data?.counts[s.id] ? ` (${data.counts[s.id]})` : ''}
        </button>))}</div>}>
      {err && <div className="mb-3 rounded-lg bg-red-50 p-3 text-red-700">{err}</div>}
      {!data ? <div className="text-black/50">{tx('Loading…', 'لوڈ ہو رہا ہے…')}</div> : data.rows.length === 0 ? (
        <div className="text-black/50">{tx('No reports in this list.', 'اس فہرست میں کوئی شکایت نہیں۔')}</div>
      ) : (
        <div className="space-y-3">
          {data.rows.map((r) => (
            <div key={r.id} className="rounded-xl border border-line p-3">
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <b>#{r.id}</b> <Pill tone={SEV[r.severity]?.tone ?? 'mut'}>{SEV[r.severity]?.label ?? r.severity}</Pill>
                <Pill tone="brand">{APP[r.app] ?? r.app}</Pill>
                <span>{r.tester_name}{r.contact ? ` · ${r.contact}` : ''}{r.device ? ` · ${r.device}` : ''}</span>
                <span className="text-black/50">{new Date(r.created_at).toLocaleString('en-PK', { timeZone: 'Asia/Karachi' })}</span>
              </div>
              <div className="mt-2 whitespace-pre-wrap"><span className="text-black/55">{tx('What they did:', 'کیا کیا:')} </span>{r.what_did}</div>
              <div className="mt-1 whitespace-pre-wrap"><span className="text-black/55">{tx('What happened:', 'کیا ہوا:')} </span>{r.what_happened}</div>
              {r.owner_note && <div className="mt-1 text-sm text-black/60">{tx('Note:', 'نوٹ:')} {r.owner_note}</div>}
              <div className="mt-2 flex flex-wrap gap-2">
                {(['seen', 'fixed', 'not_a_bug'] as const).filter((s) => s !== r.status).map((s) => (
                  <button key={s} onClick={() => { void mark(r, s); }} className="rounded-lg border border-line px-3 py-1.5 text-sm">
                    {STATUS.find((x) => x.id === s)?.label}
                  </button>))}
              </div>
            </div>
          ))}
        </div>
      )}
    </Panel>
  );
}
