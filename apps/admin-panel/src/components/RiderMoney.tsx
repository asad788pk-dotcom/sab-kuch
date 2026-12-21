'use client';
import { useEffect, useState } from 'react';
import { api, DEMO, fileUrl, hasPerm } from '@/lib/api';
import { rupees } from '@/lib/admin';
import { tx } from '@/lib/lang';
import { btn, btnMain, Field, inputCls, Modal, Panel, Pill, Table, td } from './ui';

type Mode = 'credit' | 'advance';
interface RiderMoneyRow {
  id: string; full_name: string | null; phone: string; money_mode: Mode; min_balance: number; cash_in_hand: number;
  cod_limit: number; is_online: boolean; is_verified: boolean; balance: number; pending: number;
}
interface MoneyRequest {
  id: string; rider_id: string; rider: string | null; phone: string; money_mode: Mode; amount: number; method: string;
  reference_no: string | null; sent_from: string | null; purpose: 'deposit' | 'topup'; status: 'pending' | 'verified' | 'rejected';
  receipt_url: string | null; office_note: string | null; created_at: string; decided_at: string | null; decided_by_name: string | null;
}
interface Account { method: 'easypaisa' | 'jazzcash' | 'bank' | 'raast'; title: string; number: string; bank?: string; note?: string }
interface Board { riders: RiderMoneyRow[]; requests: MoneyRequest[]; settings: { accounts: Account[] } }

const METHOD: Record<string, string> = {
  easypaisa: 'Easypaisa', jazzcash: 'JazzCash', bank: tx('Bank', 'بینک'), raast: 'Raast', cash_office: tx('Cash at office', 'دفتر میں نقد'),
};
const when = (s: string | null) => (s ? new Date(s).toLocaleString('en-PK', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '');

/**
 * Rider money: credit (udhaar) or advance (peshgi) for each rider, money riders sent (approve / turn down after
 * checking the company's own account statement), and the company accounts riders send money to.
 */
export function RiderMoney() {
  const [b, setB] = useState<Board | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState<MoneyRequest | null>(null);
  const [editing, setEditing] = useState<RiderMoneyRow | null>(null);
  const can = hasPerm('finance.act');

  const load = () => (DEMO ? Promise.resolve() : api<Board>('/admin/rider-money').then(setB).catch((e) => setErr((e as Error).message)));
  useEffect(() => { load(); const t = setInterval(load, 15000); return () => clearInterval(t); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const run = async (id: string, f: () => Promise<unknown>) => {
    setBusy(id); setErr(null);
    try { await f(); await load(); } catch (e) { setErr((e as Error).message); } finally { setBusy(null); }
  };
  const approve = (r: MoneyRequest) => run(r.id, () => api(`/admin/rider-money/requests/${r.id}/approve`, { method: 'POST' }));

  if (DEMO) return <p className="text-black/60">{tx('Not available in demo mode.', 'ڈیمو میں دستیاب نہیں۔')}</p>;
  const pending = (b?.requests ?? []).filter((r) => r.status === 'pending');
  const done = (b?.requests ?? []).filter((r) => r.status !== 'pending');
  const advanceCount = (b?.riders ?? []).filter((r) => r.money_mode === 'advance').length;

  return (
    <div className="space-y-4">
      <h1 className="text-3xl font-extrabold tracking-tight">{tx('Rider money', 'رائیڈر کا حساب')}</h1>
      <p className="max-w-[80ch] text-black/60">
        {tx('Credit (udhaar): the rider holds customers\' cash for the company up to his cash limit and hands it in. Advance (peshgi): the rider keeps money in his balance, pays the shop in cash at pickup, and the company\'s commission and delivery share come off his balance. Below his minimum he gets no new orders.',
          'ادھار: رائیڈر کسٹمر کا کیش کمپنی کے لیے اپنی حد تک رکھتا ہے اور جمع کرواتا ہے۔ پیشگی: رائیڈر بیلنس میں رقم رکھتا ہے، پیک اٹھاتے وقت دکان کو نقد دیتا ہے، اور کمپنی کا کمیشن اور ڈیلیوری کا حصہ اس کے بیلنس سے کٹتا ہے۔ کم از کم بیلنس سے نیچے اسے نیا آرڈر نہیں ملتا۔')}
      </p>
      {err && <p className="rounded-xl bg-red-50 p-3 text-red-700">{err}</p>}
      {!b ? <p className="text-black/50">{tx('Loading…', 'لوڈ ہو رہا ہے…')}</p> : (
        <>
          <div className="grid gap-3 sm:grid-cols-3">
            <Stat label={tx('Waiting to be checked', 'چیک ہونا باقی')} value={`${pending.length}`} sub={rupees(pending.reduce((a, r) => a + r.amount, 0))} tone={pending.length ? 'warn' : 'ok'} />
            <Stat label={tx('Riders on advance', 'پیشگی والے رائیڈر')} value={`${advanceCount}`} sub={tx(`${b.riders.length - advanceCount} on credit`, `${b.riders.length - advanceCount} ادھار پر`)} />
            <Stat label={tx('Advance balances (total)', 'پیشگی بیلنس (کل)')} value={rupees(b.riders.filter((r) => r.money_mode === 'advance').reduce((a, r) => a + r.balance, 0))}
              sub={tx('riders\' money held by the company', 'کمپنی کے پاس رائیڈرز کی رقم')} />
          </div>

          <Panel title={tx('Money riders sent: check and approve', 'رائیڈرز کی بھیجی رقم: چیک کر کے منظور کریں')}>
            <p className="mb-3 text-sm text-black/55">{tx('Open the receipt, find the same amount and transaction number in the company\'s own Easypaisa / JazzCash / bank statement, then approve. Approved money goes into the rider\'s balance at once.',
              'رسید کھولیں، کمپنی کے اپنے ایزی پیسہ / جاز کیش / بینک اسٹیٹمنٹ میں یہی رقم اور ٹرانزیکشن نمبر دیکھیں، پھر منظور کریں۔ منظور رقم فوراً رائیڈر کے بیلنس میں چلی جاتی ہے۔')}</p>
            {!pending.length ? <p className="text-black/50">{tx('Nothing waiting.', 'کچھ باقی نہیں۔')}</p> : (
              <Table head={[tx('Rider', 'رائیڈر'), tx('Amount', 'رقم'), tx('Sent by', 'ذریعہ'), tx('Transaction no.', 'ٹرانزیکشن نمبر'), tx('Receipt', 'رسید'), tx('Sent at', 'وقت'), '']}>
                {pending.map((r) => (
                  <tr key={r.id}>
                    <td className={`${td} font-semibold`}>{r.rider ?? '—'}<div className="text-sm font-normal text-black/50">{r.phone} · {r.purpose === 'topup' ? tx('top-up', 'بیلنس') : tx('cash hand-in', 'کیش جمع')}</div></td>
                    <td className={`${td} text-lg font-extrabold tabular-nums`}>{rupees(r.amount)}</td>
                    <td className={td}>{METHOD[r.method] ?? r.method}{r.sent_from && <div className="text-sm text-black/50">{tx('from', 'سے')} {r.sent_from}</div>}</td>
                    <td className={`${td} font-mono`}>{r.reference_no ?? '—'}</td>
                    <td className={td}>{r.receipt_url
                      ? <a href={fileUrl(r.receipt_url)} target="_blank" rel="noreferrer"><img src={fileUrl(r.receipt_url)} alt={tx('Receipt', 'رسید')} className="h-16 w-16 rounded-lg border border-line object-cover" /></a>
                      : <span className="text-black/40">—</span>}</td>
                    <td className={`${td} whitespace-nowrap text-sm`}>{when(r.created_at)}</td>
                    <td className={`${td} whitespace-nowrap text-right`}>
                      {can && <>
                        <button disabled={busy === r.id} onClick={() => approve(r)} className="h-10 rounded-xl bg-ok px-3 text-sm font-semibold text-white disabled:opacity-40">{tx('Approve', 'منظور کریں')}</button>
                        <button disabled={busy === r.id} onClick={() => setRejecting(r)} className="ml-2 h-10 rounded-xl border border-line px-3 text-sm font-semibold">{tx('Turn down', 'رد کریں')}</button>
                      </>}
                    </td>
                  </tr>
                ))}
              </Table>
            )}
          </Panel>

          <Panel title={tx('Each rider: credit or advance', 'ہر رائیڈر: ادھار یا پیشگی')}>
            <Table head={[tx('Rider', 'رائیڈر'), tx('Way of working', 'طریقہ'), tx('Balance', 'بیلنس'), tx('Company cash with him', 'اس کے پاس کمپنی کا کیش'), tx('Gets orders?', 'آرڈر ملیں گے؟'), '']}>
              {b.riders.map((r) => {
                const adv = r.money_mode === 'advance';
                const ok = adv ? r.balance >= r.min_balance : r.cash_in_hand < r.cod_limit;
                return (
                  <tr key={r.id}>
                    <td className={`${td} font-semibold`}>{r.full_name ?? '—'}<div className="text-sm font-normal text-black/50">{r.phone}{r.pending ? ` · ${r.pending} ${tx('waiting', 'باقی')}` : ''}</div></td>
                    <td className={td}>{adv ? <Pill tone="brand">{tx('Advance', 'پیشگی')}</Pill> : <Pill>{tx('Credit', 'ادھار')}</Pill>}
                      <div className="mt-1 text-sm text-black/50">{adv ? tx(`minimum ${rupees(r.min_balance)}`, `کم از کم ${rupees(r.min_balance)}`) : tx(`limit ${rupees(r.cod_limit)}`, `حد ${rupees(r.cod_limit)}`)}</div></td>
                    <td className={`${td} tabular-nums font-semibold ${r.balance < 0 ? 'text-red-700' : ''}`}>{rupees(r.balance)}</td>
                    <td className={`${td} tabular-nums`}>{rupees(r.cash_in_hand)}</td>
                    <td className={td}>{!r.is_verified ? <Pill tone="warn">{tx('Not verified', 'تصدیق نہیں')}</Pill> : ok ? <Pill tone="ok">{tx('Yes', 'ہاں')}</Pill>
                      : <Pill tone="bad">{adv ? tx('No: balance low', 'نہیں: بیلنس کم') : tx('No: cash limit full', 'نہیں: کیش حد پوری')}</Pill>}</td>
                    <td className={`${td} text-right`}>{can && <button onClick={() => setEditing(r)} className="h-10 rounded-xl border border-line px-3 text-sm font-semibold">{tx('Change', 'بدلیں')}</button>}</td>
                  </tr>
                );
              })}
            </Table>
          </Panel>

          <Accounts accounts={b.settings.accounts} can={can} onSaved={load} />

          {!!done.length && (
            <Panel title={tx('Checked in the last 30 days', 'پچھلے 30 دن میں چیک ہوئی')}>
              <Table head={[tx('Rider', 'رائیڈر'), tx('Amount', 'رقم'), tx('Sent by', 'ذریعہ'), tx('Transaction no.', 'ٹرانزیکشن نمبر'), tx('Result', 'نتیجہ'), tx('By', 'کس نے')]}>
                {done.map((r) => (
                  <tr key={r.id}>
                    <td className={td}>{r.rider ?? '—'}</td>
                    <td className={`${td} tabular-nums`}>{rupees(r.amount)}</td>
                    <td className={td}>{METHOD[r.method] ?? r.method}</td>
                    <td className={`${td} font-mono`}>{r.reference_no ?? '—'}</td>
                    <td className={td}>{r.status === 'verified' ? <Pill tone="ok">{tx('Approved', 'منظور')}</Pill> : <Pill tone="bad">{tx('Turned down', 'رد')}</Pill>}
                      {r.office_note && <div className="text-sm text-black/50">{r.office_note}</div>}</td>
                    <td className={`${td} text-sm`}>{r.decided_by_name ?? ''}<div className="text-black/50">{when(r.decided_at)}</div></td>
                  </tr>
                ))}
              </Table>
            </Panel>
          )}
        </>
      )}
      {rejecting && <RejectDialog r={rejecting} onClose={() => setRejecting(null)} onDone={() => { setRejecting(null); load(); }} />}
      {editing && <ModeDialog r={editing} onClose={() => setEditing(null)} onDone={() => { setEditing(null); load(); }} />}
    </div>
  );
}

function Stat({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: 'ok' | 'warn' }) {
  return (
    <div className={`rounded-2xl border p-4 ${tone === 'warn' ? 'border-amber-300 bg-amber-50' : 'border-line bg-white'}`}>
      <div className="text-sm text-black/55">{label}</div>
      <div className="text-3xl font-extrabold tabular-nums">{value}</div>
      {sub && <div className="text-sm text-black/50">{sub}</div>}
    </div>
  );
}

function RejectDialog({ r, onClose, onDone }: { r: MoneyRequest; onClose: () => void; onDone: () => void }) {
  const [note, setNote] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true); setErr(null);
    try { await api(`/admin/rider-money/requests/${r.id}/reject`, { method: 'POST', body: JSON.stringify({ note }) }); onDone(); }
    catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <Modal title={tx(`Turn down ${rupees(r.amount)} from ${r.rider ?? 'rider'}`, `${r.rider ?? 'رائیڈر'} کے ${rupees(r.amount)} رد کریں`)}>
      <Field label={tx('Reason (the rider sees it)', 'وجہ (رائیڈر کو نظر آئے گی)')}>
        <input className={inputCls} value={note} onChange={(e) => setNote(e.target.value)} placeholder={tx('Not in our statement', 'ہمارے اسٹیٹمنٹ میں نہیں')} aria-label={tx('Reason', 'وجہ')} />
      </Field>
      {err && <p className="mt-2 text-red-700">{err}</p>}
      <div className="mt-4 flex gap-2">
        <button className={btnMain} disabled={busy || note.trim().length < 3} onClick={go}>{tx('Turn down', 'رد کریں')}</button>
        <button className={btn} onClick={onClose}>{tx('Cancel', 'واپس')}</button>
      </div>
    </Modal>
  );
}

function ModeDialog({ r, onClose, onDone }: { r: RiderMoneyRow; onClose: () => void; onDone: () => void }) {
  const [mode, setMode] = useState<Mode>(r.money_mode);
  const [minB, setMinB] = useState(String(r.min_balance));
  const [limit, setLimit] = useState(String(r.cod_limit));
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true); setErr(null);
    try {
      await api(`/admin/riders/${r.id}/money`, { method: 'PATCH', body: JSON.stringify({ mode, minBalance: Number(minB), codLimit: Number(limit) }) });
      onDone();
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <Modal title={tx(`How ${r.full_name ?? 'this rider'} works with money`, `${r.full_name ?? 'یہ رائیڈر'} کا رقم کا طریقہ`)}>
      <div className="grid gap-2">
        {(['credit', 'advance'] as Mode[]).map((m) => (
          <label key={m} className={`flex cursor-pointer gap-3 rounded-xl border p-3 ${mode === m ? 'border-plum bg-plum/5' : 'border-line'}`}>
            <input type="radio" name="mode" checked={mode === m} onChange={() => setMode(m)} className="mt-1" />
            <span>
              <span className="block font-bold">{m === 'credit' ? tx('Credit (udhaar)', 'ادھار') : tx('Advance balance (peshgi)', 'پیشگی بیلنس')}</span>
              <span className="block text-sm text-black/55">{m === 'credit'
                ? tx('Holds customers\' cash for the company up to his limit, hands it in; earnings paid weekly.', 'کسٹمر کا کیش کمپنی کے لیے حد تک رکھتا ہے اور جمع کرواتا ہے؛ کمائی ہر ہفتے ملتی ہے۔')
                : tx('Puts money in first; pays the shop in cash; commission and delivery share come off his balance.', 'پہلے رقم ڈالتا ہے؛ دکان کو نقد دیتا ہے؛ کمیشن اور ڈیلیوری کا حصہ بیلنس سے کٹتا ہے۔')}</span>
            </span>
          </label>
        ))}
      </div>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <Field label={tx('Minimum balance (advance)', 'کم از کم بیلنس (پیشگی)')} hint={tx('Below it: no new orders', 'اس سے کم: نیا آرڈر نہیں')}>
          <input className={inputCls} inputMode="numeric" value={minB} onChange={(e) => setMinB(e.target.value)} aria-label={tx('Minimum balance', 'کم از کم بیلنس')} />
        </Field>
        <Field label={tx('Cash limit (credit)', 'کیش حد (ادھار)')} hint={tx('At it: no new cash orders', 'اس پر: نیا کیش آرڈر نہیں')}>
          <input className={inputCls} inputMode="numeric" value={limit} onChange={(e) => setLimit(e.target.value)} aria-label={tx('Cash limit', 'کیش حد')} />
        </Field>
      </div>
      {mode === 'advance' && r.money_mode === 'credit' && r.cash_in_hand > 0 && (
        <p className="mt-3 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">{tx(`He still holds ${rupees(r.cash_in_hand)} of company cash. It stays against his balance until he hands it in.`, `اس کے پاس ابھی ${rupees(r.cash_in_hand)} کمپنی کا کیش ہے۔ جمع کروانے تک یہ اس کے بیلنس میں منفی رہے گا۔`)}</p>
      )}
      {mode === 'credit' && r.money_mode === 'advance' && r.balance > 0 && (
        <p className="mt-3 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">{tx(`His advance balance of ${rupees(r.balance)} will be paid back with the next weekly payout.`, `اس کا ${rupees(r.balance)} پیشگی بیلنس اگلی ہفتہ وار ادائیگی میں واپس ہو جائے گا۔`)}</p>
      )}
      {err && <p className="mt-2 text-red-700">{err}</p>}
      <div className="mt-4 flex gap-2">
        <button className={btnMain} disabled={busy} onClick={go}>{tx('Save', 'محفوظ کریں')}</button>
        <button className={btn} onClick={onClose}>{tx('Cancel', 'واپس')}</button>
      </div>
    </Modal>
  );
}

function Accounts({ accounts, can, onSaved }: { accounts: Account[]; can: boolean; onSaved: () => void }) {
  const [rows, setRows] = useState<Account[]>(accounts);
  const [edit, setEdit] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (!edit) setRows(accounts); }, [accounts, edit]);
  const set = (i: number, k: keyof Account, v: string) => setRows(rows.map((r, n) => (n === i ? { ...r, [k]: v } : r)));
  const save = async () => {
    setBusy(true); setErr(null);
    try {
      await api('/admin/rider-money/settings', { method: 'PUT', body: JSON.stringify({ accounts: rows.map((r) => ({ ...r, bank: r.bank || undefined, note: r.note || undefined })) }) });
      setEdit(false); onSaved();
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <Panel title={tx('Company accounts riders send money to', 'کمپنی کے اکاؤنٹ جہاں رائیڈر رقم بھیجیں')}
      right={can && !edit ? <button className={btn} onClick={() => setEdit(true)}>{tx('Edit', 'بدلیں')}</button> : undefined}>
      <p className="mb-3 text-sm text-black/55">{tx('Every rider sees these in the app. Write only the company\'s own accounts. Every change is saved in the audit log.',
        'ہر رائیڈر ایپ میں یہ دیکھتا ہے۔ صرف کمپنی کے اپنے اکاؤنٹ لکھیں۔ ہر تبدیلی آڈٹ لاگ میں محفوظ ہوتی ہے۔')}</p>
      {!edit ? (
        !accounts.length ? <p className="text-black/50">{tx('None yet. Riders are told to ask the office.', 'ابھی کوئی نہیں۔ رائیڈر کو دفتر سے پوچھنے کا کہا جاتا ہے۔')}</p> : (
          <ul className="grid gap-2 sm:grid-cols-2">
            {accounts.map((a, i) => (
              <li key={i} className="rounded-xl border border-line p-3">
                <div className="font-bold">{METHOD[a.method]}{a.bank ? ` · ${a.bank}` : ''}</div>
                <div className="font-mono text-lg">{a.number}</div>
                <div className="text-sm text-black/55">{a.title}{a.note ? ` · ${a.note}` : ''}</div>
              </li>
            ))}
          </ul>
        )
      ) : (
        <div className="space-y-3">
          {rows.map((r, i) => (
            <div key={i} className="grid gap-2 rounded-xl border border-line p-3 sm:grid-cols-[140px_1fr_1fr_1fr_auto]">
              <select className={inputCls} value={r.method} onChange={(e) => set(i, 'method', e.target.value)} aria-label={tx('Kind', 'قسم')}>
                {(['easypaisa', 'jazzcash', 'bank', 'raast'] as const).map((m) => <option key={m} value={m}>{METHOD[m]}</option>)}
              </select>
              <input className={inputCls} value={r.number} onChange={(e) => set(i, 'number', e.target.value)} placeholder={tx('Number / IBAN', 'نمبر / IBAN')} aria-label={tx('Number', 'نمبر')} />
              <input className={inputCls} value={r.title} onChange={(e) => set(i, 'title', e.target.value)} placeholder={tx('Account title', 'اکاؤنٹ ٹائٹل')} aria-label={tx('Account title', 'اکاؤنٹ ٹائٹل')} />
              <input className={inputCls} value={r.method === 'bank' ? r.bank ?? '' : r.note ?? ''} onChange={(e) => set(i, r.method === 'bank' ? 'bank' : 'note', e.target.value)}
                placeholder={r.method === 'bank' ? tx('Bank name', 'بینک کا نام') : tx('Note (optional)', 'نوٹ (اختیاری)')} aria-label={tx('Bank or note', 'بینک یا نوٹ')} />
              <button className={btn} onClick={() => setRows(rows.filter((_, n) => n !== i))}>{tx('Remove', 'ہٹائیں')}</button>
            </div>
          ))}
          {rows.length < 6 && <button className={btn} onClick={() => setRows([...rows, { method: 'easypaisa', title: '', number: '' }])}>{tx('+ Add account', '+ اکاؤنٹ شامل کریں')}</button>}
          {err && <p className="text-red-700">{err}</p>}
          <div className="flex gap-2">
            <button className={btnMain} disabled={busy} onClick={save}>{tx('Save', 'محفوظ کریں')}</button>
            <button className={btn} onClick={() => { setEdit(false); setRows(accounts); }}>{tx('Cancel', 'واپس')}</button>
          </div>
        </div>
      )}
    </Panel>
  );
}
