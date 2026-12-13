'use client';
import { useEffect, useState } from 'react';
import { hasPerm } from '@/lib/api';
import { rupees, STATUS_LABEL } from '@/lib/admin';
import { downloadSheet, office, pkTime, today, type Period, type Row } from '@/lib/office';
import { btn, btnMain, Field, inputCls, Modal, Panel, Pill, Table, td } from './ui';

type View = 'riders' | 'stores' | 'collections';

function PeriodPicker({ p, onChange }: { p: Period; onChange: (p: Period) => void }) {
  return (
    <span className="flex flex-wrap items-center gap-2">
      <input type="date" className="h-10 rounded-lg border border-line px-2" value={p.from ?? ''} onChange={(e) => onChange({ ...p, from: e.target.value })} aria-label="Kab se" />
      <input type="date" className="h-10 rounded-lg border border-line px-2" value={p.to ?? ''} onChange={(e) => onChange({ ...p, to: e.target.value })} aria-label="Kab tak" />
    </span>
  );
}

function SheetButton({ path, name, onErr }: { path: string; name: string; onErr: (m: string) => void }) {
  if (!hasPerm('export.run')) return null;
  return <button className={btn} onClick={() => downloadSheet(path, name).catch((e) => onErr((e as Error).message))}>Excel sheet</button>;
}

/** Riders' and businesses' accounts, plus collecting commission from businesses that keep the cash themselves. */
export function Ledgers() {
  const [view, setView] = useState<View>('riders');
  const [p, setP] = useState<Period>({ from: today(), to: today() });
  const [rows, setRows] = useState<Row[] | null>(null);
  const [open, setOpen] = useState<{ kind: 'rider' | 'store'; id: string } | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const load = () => {
    setRows(null); setErr(null);
    if (view === 'riders') office.riders(p).then((r) => setRows(r.riders)).catch((e) => setErr((e as Error).message));
    if (view === 'stores') office.stores(p).then((r) => setRows(r.stores)).catch((e) => setErr((e as Error).message));
  };
  useEffect(() => { if (view !== 'collections') load(); }, [view]);

  return (
    <div className="space-y-4">
      <h1 className="text-3xl font-extrabold tracking-tight">Hisaab (ledger)</h1>
      <div className="flex flex-wrap gap-2">
        {([['riders', 'Riders'], ['stores', 'Karobar / pharmacies'], ['collections', 'Commission wasooli']] as [View, string][])
          .filter(([v]) => v !== 'collections' || hasPerm('finance.view'))
          .map(([v, l]) => (
            <button key={v} onClick={() => setView(v)} className={`h-10 rounded-full border px-4 text-sm font-semibold ${view === v ? 'border-plum bg-plum text-white' : 'border-line bg-white'}`}>{l}</button>
          ))}
      </div>
      {err && <p role="alert" className="rounded-xl bg-red-50 p-3 text-red-700">{err}</p>}

      {view === 'riders' && (
        <Panel title="Har rider ka hisaab" right={<span className="flex flex-wrap gap-2"><PeriodPicker p={p} onChange={setP} /><button className={btn} onClick={load}>Dikhayein</button>
          <SheetButton path={office.sheetPath('/admin/ledgers/riders', p)} name="riders" onErr={setErr} /></span>}>
          {!rows ? <p className="text-black/50">Load ho raha hai…</p> : (
            <Table head={['Rider', 'Deliveries', 'Kamai', 'Cash liya', 'Abhi paas cash', 'Pehla pickup', 'Aakhri delivery', '']}>
              {rows.map((r) => (
                <tr key={r.rider_id} className="cursor-pointer hover:bg-black/[0.03]" onClick={() => setOpen({ kind: 'rider', id: r.rider_id })}>
                  <td className={td}><b>{r.rider ?? '—'}</b> {r.is_online && <Pill tone="ok">online</Pill>}<br /><span className="text-sm text-black/50">{r.phone}</span></td>
                  <td className={td}>{r.deliveries}</td><td className={td}>{rupees(r.earnings)}</td><td className={td}>{rupees(r.cash_collected)}</td>
                  <td className={td}>{rupees(r.cash_in_hand)}</td><td className={`${td} text-sm`}>{pkTime(r.first_pickup)}</td><td className={`${td} text-sm`}>{pkTime(r.last_delivery)}</td>
                  <td className={`${td} text-sm underline`}>Poora hisaab</td>
                </tr>
              ))}
            </Table>
          )}
        </Panel>
      )}

      {view === 'stores' && (
        <Panel title="Har karobar ka hisaab" right={<span className="flex flex-wrap gap-2"><PeriodPicker p={p} onChange={setP} /><button className={btn} onClick={load}>Dikhayein</button>
          <SheetButton path={office.sheetPath('/admin/ledgers/stores', p)} name="businesses" onErr={setErr} /></span>}>
          {!rows ? <p className="text-black/50">Load ho raha hai…</p> : (
            <Table head={['Karobar', 'Orders', 'Bill', 'Commission', 'Service kaam', 'Abhi balance', 'Payout baqi', '']}>
              {rows.map((r) => (
                <tr key={r.store_id} className="cursor-pointer hover:bg-black/[0.03]" onClick={() => setOpen({ kind: 'store', id: r.store_id })}>
                  <td className={td}><b>{r.store_name}</b><br /><span className="text-sm text-black/50">{r.business_type}{r.has_own_riders ? ' · apne rider' : ''}</span></td>
                  <td className={td}>{r.orders}</td><td className={td}>{rupees(r.bills)}</td><td className={td}>{rupees(r.commission)}</td>
                  <td className={td}>{r.service_jobs ? `${r.service_jobs} · ${rupees(r.service_commission)}` : '—'}</td>
                  <td className={td}><Balance v={r.balance_now} /></td><td className={td}>{rupees(r.payout_pending)}</td>
                  <td className={`${td} text-sm underline`}>Poora hisaab</td>
                </tr>
              ))}
            </Table>
          )}
        </Panel>
      )}

      {view === 'collections' && <Collections onErr={setErr} />}

      {open?.kind === 'rider' && <RiderLedger id={open.id} onClose={() => setOpen(null)} />}
      {open?.kind === 'store' && <StoreLedger id={open.id} onClose={() => setOpen(null)} />}
    </div>
  );
}

/** + company owes them; - they owe the company. */
function Balance({ v }: { v: number }) {
  if (!v) return <span>Rs 0</span>;
  return v > 0 ? <span className="text-ok">{rupees(v)} company dey gi</span> : <span className="text-red-700">{rupees(-v)} un se lena hai</span>;
}

function Side({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="fixed inset-0 z-40 flex justify-end bg-black/30" onClick={onClose}>
      <aside role="dialog" aria-label={title} className="h-full w-full max-w-3xl overflow-y-auto bg-white p-5" onClick={(e) => e.stopPropagation()}>
        <div className="mb-3 flex items-start justify-between gap-2"><h2 className="text-2xl font-extrabold">{title}</h2><button className={btn} onClick={onClose}>Band</button></div>
        {children}
      </aside>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: React.ReactNode }) {
  return <div className="rounded-xl border border-line p-3"><div className="text-sm text-black/55">{label}</div><div className="text-lg font-bold">{value}</div></div>;
}

function RiderLedger({ id, onClose }: { id: string; onClose: () => void }) {
  const [p, setP] = useState<Period>({ from: today(), to: today() });
  const [d, setD] = useState<Row | null>(null);
  const [trail, setTrail] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const load = () => office.riderLedger(id, p).then(setD).catch((e) => setErr((e as Error).message));
  useEffect(() => { void load(); }, [id]);
  return (
    <Side title={d ? `Rider: ${d.rider.name ?? ''}` : 'Rider ka hisaab'} onClose={onClose}>
      <div className="mb-3 flex flex-wrap gap-2"><PeriodPicker p={p} onChange={setP} /><button className={btn} onClick={load}>Dikhayein</button>
        <SheetButton path={office.sheetPath(`/admin/ledgers/riders/${id}`, p)} name="rider" onErr={setErr} /></div>
      {err && <p role="alert" className="mb-3 rounded-xl bg-red-50 p-3 text-red-700">{err}</p>}
      {!d ? <p className="text-black/50">Load ho raha hai…</p> : (
        <>
          <p className="mb-3 text-black/60">{d.rider.phone} · {d.rider.vehicle_type} {d.rider.vehicle_reg_no ?? ''}</p>
          <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
            <Stat label="Deliveries" value={d.summary.deliveries} />
            <Stat label="Kamai" value={rupees(d.summary.earnings)} />
            <Stat label="Cash liya (COD)" value={rupees(d.summary.cashCollected)} />
            <Stat label="Jama karwaya (verify)" value={rupees(d.summary.depositedVerified)} />
            <Stat label="Jama verify baqi" value={rupees(d.summary.depositsPending)} />
            <Stat label="Abhi paas cash (kul)" value={rupees(d.summary.cashInHand)} />
            <Stat label="Payout mila" value={rupees(d.summary.paidOut)} />
            <Stat label="Ledger balance" value={<Balance v={d.summary.balance} />} />
          </div>
          <h3 className="mt-5 mb-2 font-bold">Har delivery: kahan se uthaya, kab, kahan chhora</h3>
          <Table head={['Order', 'Uthaya (kahan / kab)', 'Chhora (kahan / kab)', 'Minute', 'Cash', 'Kamai', 'Cash kahan']}>
            {d.deliveries.map((x: Row) => (
              <tr key={x.order_id} className="cursor-pointer hover:bg-black/[0.03]" onClick={() => setTrail(x.order_id)}>
                <td className={`${td} font-semibold underline`}>{x.order_number}</td>
                <td className={`${td} text-sm`}>{x.pickup_from}<br /><span className="text-black/50">{pkTime(x.picked_up_at)}</span></td>
                <td className={`${td} text-sm`}>{x.dropped_at ?? '—'}<br /><span className="text-black/50">{pkTime(x.delivered_at)}</span></td>
                <td className={td}>{x.ride_minutes ?? '—'}</td><td className={td}>{rupees(x.cash_collected)}</td><td className={td}>{rupees(x.earning)}</td>
                <td className={`${td} text-sm`}>{x.cash_status}</td>
              </tr>
            ))}
          </Table>
          {d.deposits.length > 0 && (
            <>
              <h3 className="mt-5 mb-2 font-bold">Cash jama</h3>
              <Table head={['Kab', 'Rupay', 'Tareeqa', 'Halat']}>
                {d.deposits.map((x: Row) => <tr key={x.id}><td className={td}>{pkTime(x.created_at)}</td><td className={td}>{rupees(x.amount)}</td><td className={td}>{x.method}</td><td className={td}>{x.status}</td></tr>)}
              </Table>
            </>
          )}
        </>
      )}
      {trail && <OrderTrail orderId={trail} onClose={() => setTrail(null)} />}
    </Side>
  );
}

function StoreLedger({ id, onClose }: { id: string; onClose: () => void }) {
  const [p, setP] = useState<Period>({});
  const [d, setD] = useState<Row | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const load = () => office.storeLedger(id, p).then((x) => { setD(x); if (!p.from) setP({ from: x.from, to: x.to }); }).catch((e) => setErr((e as Error).message));
  useEffect(() => { void load(); }, [id]);
  return (
    <Side title={d ? d.store.store_name : 'Karobar ka hisaab'} onClose={onClose}>
      <div className="mb-3 flex flex-wrap gap-2"><PeriodPicker p={p} onChange={setP} /><button className={btn} onClick={load}>Dikhayein</button>
        <SheetButton path={office.sheetPath(`/admin/ledgers/stores/${id}`, p)} name="business" onErr={setErr} /></div>
      {err && <p role="alert" className="mb-3 rounded-xl bg-red-50 p-3 text-red-700">{err}</p>}
      {!d ? <p className="text-black/50">Load ho raha hai…</p> : (
        <>
          <p className="mb-3 text-black/60">{d.store.business_type}{d.store.has_own_riders ? ' · apne rider' : ''}</p>
          <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
            <Stat label="Orders" value={d.summary.orders} />
            <Stat label="Bill (discount ke baad)" value={rupees(d.summary.bills)} />
            <Stat label="Commission kata" value={rupees(d.summary.commission)} />
            <Stat label="Karobar ka hissa" value={rupees(d.summary.yourShare)} />
            <Stat label="Service kaam" value={`${d.summary.serviceJobs} · ${rupees(d.summary.serviceCommission)}`} />
            <Stat label="Cash karobar ke paas" value={rupees(d.summary.cashAtBusiness)} />
            <Stat label="Payout sheet baqi" value={rupees(d.summary.payoutSheetsPending)} />
            <Stat label="Abhi balance" value={<Balance v={d.summary.balanceNow} />} />
          </div>
          <h3 className="mt-5 mb-2 font-bold">Orders</h3>
          <Table head={['Order', 'Kab', 'Bill', 'Commission', 'Karobar ka hissa', 'Cash kahan']}>
            {d.orders.map((x: Row) => (
              <tr key={x.order_number}><td className={td}>{x.order_number}</td><td className={`${td} text-sm`}>{pkTime(x.delivered_at)}</td><td className={td}>{rupees(x.bill)}</td>
                <td className={td}>{rupees(x.commission)} ({x.commission_percent}%)</td><td className={td}>{rupees(x.your_share)}</td><td className={`${td} text-sm`}>{x.cash_with}</td></tr>
            ))}
          </Table>
          {d.payouts.length > 0 && (
            <>
              <h3 className="mt-5 mb-2 font-bold">Payouts</h3>
              <Table head={['Muddat', 'Rupay', 'Halat', 'Transfer']}>
                {d.payouts.map((x: Row) => <tr key={x.id}><td className={td}>{String(x.period_start).slice(0, 10)} → {String(x.period_end).slice(0, 10)}</td><td className={td}>{rupees(x.amount)}</td><td className={td}>{x.status}</td><td className={td}>{x.transfer_ref ?? '—'}</td></tr>)}
              </Table>
            </>
          )}
        </>
      )}
    </Side>
  );
}

/** Businesses that delivered themselves and kept the cash owe the company its commission: record each collection here. */
function Collections({ onErr }: { onErr: (m: string) => void }) {
  const [d, setD] = useState<{ owed: Row[]; total: number; recent: Row[] } | null>(null);
  const [form, setForm] = useState<{ storeId: string; name: string; owes: number } | null>(null);
  const [f, setF] = useState({ amount: '', method: 'cash', referenceNo: '', note: '' });
  const load = () => office.collections().then(setD).catch((e) => onErr((e as Error).message));
  useEffect(() => { void load(); }, []);
  return (
    <>
      <Panel title={`Karobar jin se commission lena hai${d ? ` · kul ${rupees(d.total)}` : ''}`}>
        {!d ? <p className="text-black/50">Load ho raha hai…</p> : d.owed.length === 0 ? <p className="text-black/50">Kisi se kuch lena baqi nahi.</p> : (
          <Table head={['Karobar', 'Qisam', 'Phone', 'Lena hai', 'Aakhri wasooli', '']}>
            {d.owed.map((x) => (
              <tr key={x.store_id}>
                <td className={`${td} font-semibold`}>{x.store_name}</td><td className={td}>{x.business_type}</td><td className={td}>{x.business_phone ?? '—'}</td>
                <td className={`${td} text-red-700`}>{rupees(x.owes)}</td><td className={`${td} text-sm`}>{pkTime(x.last_collected_at)}</td>
                <td className={td}>{hasPerm('finance.act') && <button className="underline" onClick={() => { setF({ amount: String(x.owes), method: 'cash', referenceNo: '', note: '' }); setForm({ storeId: x.store_id, name: x.store_name, owes: x.owes }); }}>Wasooli likhein</button>}</td>
              </tr>
            ))}
          </Table>
        )}
      </Panel>
      {d && d.recent.length > 0 && (
        <Panel title="Pichhli wasooliyan">
          <Table head={['Kab', 'Karobar', 'Rupay', 'Tareeqa', 'Reference', 'Kis ne']}>
            {d.recent.map((x) => <tr key={x.id}><td className={td}>{pkTime(x.created_at)}</td><td className={td}>{x.store_name}</td><td className={td}>{rupees(x.amount)}</td><td className={td}>{x.method}</td><td className={td}>{x.reference_no ?? '—'}</td><td className={td}>{x.by_name ?? '—'}</td></tr>)}
          </Table>
        </Panel>
      )}
      {form && (
        <Modal title={`Wasooli: ${form.name}`}>
          <p className="mb-3 text-sm text-black/60">Lena hai: {rupees(form.owes)}. Is se zyada nahi likh sakte.</p>
          <div className="space-y-3">
            <Field label="Rupay"><input className={inputCls} inputMode="decimal" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} aria-label="Rupay" /></Field>
            <Field label="Tareeqa">
              <select className={inputCls} value={f.method} onChange={(e) => setF({ ...f, method: e.target.value })} aria-label="Tareeqa">
                <option value="cash">Cash</option><option value="bank">Bank transfer</option><option value="jazzcash">JazzCash</option><option value="easypaisa">Easypaisa</option>
              </select>
            </Field>
            <Field label="Reference / raseed number"><input className={inputCls} value={f.referenceNo} onChange={(e) => setF({ ...f, referenceNo: e.target.value })} aria-label="Reference" /></Field>
            <Field label="Note"><input className={inputCls} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} aria-label="Note" /></Field>
          </div>
          <div className="mt-4 flex gap-2">
            <button className={btnMain} onClick={() => office.collect({ storeId: form.storeId, amount: Number(f.amount), method: f.method, referenceNo: f.referenceNo || undefined, note: f.note || undefined })
              .then(() => { setForm(null); void load(); }).catch((e) => onErr((e as Error).message))}>Save</button>
            <button className={btn} onClick={() => setForm(null)}>Wapas</button>
          </div>
        </Modal>
      )}
    </>
  );
}

/** One click: the whole story of one order (who, where, when, money). */
export function OrderTrail({ orderId, onClose }: { orderId: string; onClose: () => void }) {
  const [d, setD] = useState<Row | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { office.trail(orderId).then(setD).catch((e) => setErr((e as Error).message)); }, [orderId]);
  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/30" onClick={onClose}>
      <aside role="dialog" aria-label="Order ki kahani" className="h-full w-full max-w-xl overflow-y-auto bg-white p-5" onClick={(e) => e.stopPropagation()}>
        <div className="mb-3 flex items-start justify-between gap-2"><h2 className="text-2xl font-extrabold">{d?.order_number ?? 'Order'}</h2><button className={btn} onClick={onClose}>Band</button></div>
        {err && <p role="alert" className="rounded-xl bg-red-50 p-3 text-red-700">{err}</p>}
        {d && (
          <div className="space-y-4 text-[15px]">
            <p><Pill>{STATUS_LABEL[d.status] ?? d.status}</Pill> {d.payment_method} · {d.delivery_mode === 'platform_rider' ? 'company rider' : 'karobar ka rider'}</p>
            <div className="grid gap-2 md:grid-cols-2">
              <Stat label="Customer" value={<span className="text-base">{d.customer_name ?? '—'}<br /><span className="text-sm font-normal text-black/55">{d.customer_phone}</span></span>} />
              <Stat label="Karobar (customer ko dikha)" value={<span className="text-base">{d.store_name}<br /><span className="text-sm font-normal text-black/55">{d.shown_to_customer_as}</span></span>} />
              <Stat label="Rider" value={<span className="text-base">{d.rider_name ?? '—'}</span>} />
              <Stat label="Pata" value={<span className="text-base font-normal">{d.delivery_address ?? '—'}</span>} />
            </div>
            {d.money && (
              <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
                <Stat label="Customer ne diya" value={rupees(d.money.customerPaid)} /><Stat label="Karobar ka hissa" value={rupees(d.money.businessShare)} />
                <Stat label="Rider ki kamai" value={rupees(d.money.riderEarning)} /><Stat label="Company ki aamdani" value={rupees(d.money.companyIncome)} />
              </div>
            )}
            <div>
              <h3 className="mb-1 font-bold">Waqt ke hisaab se</h3>
              <ol className="space-y-1">
                {d.steps.map((s: Row, i: number) => (
                  <li key={i} className="flex gap-3 border-b border-line py-1"><span className="w-36 shrink-0 text-sm text-black/55">{pkTime(s.created_at)}</span>
                    <span>{STATUS_LABEL[s.to_status] ?? s.to_status}{s.by_name ? ` · ${s.by_name}` : ''}{s.note ? ` · ${s.note}` : ''}</span></li>
                ))}
              </ol>
            </div>
            {d.handovers.length > 0 && <p className="text-sm">Pharmacy badli: {d.handovers.map((h: Row) => `${h.from_store} → ${h.to_store ?? '?'} (${h.reason})`).join(' · ')}</p>}
            <Table head={['Cheez', 'Tadaad', 'Qeemat']}>
              {d.items.map((x: Row, i: number) => <tr key={i}><td className={td}>{x.product_name} {x.variant_label ?? ''}</td><td className={td}>{x.quantity}</td><td className={td}>{rupees(x.line_total)}</td></tr>)}
            </Table>
            {d.tickets.length > 0 && <p className="text-sm">Shikayatein: {d.tickets.map((t: Row) => `${t.ticket_number} (${t.status})`).join(', ')}</p>}
            {d.notes.length > 0 && <div className="text-sm">{d.notes.map((n: Row, i: number) => <p key={i}>{pkTime(n.created_at)} · {n.author ?? ''}: {n.body}</p>)}</div>}
          </div>
        )}
      </aside>
    </div>
  );
}
