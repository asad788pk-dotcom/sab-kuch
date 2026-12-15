'use client';
import { useEffect, useState } from 'react';
import { hasPerm } from '@/lib/api';
import { rupees, STATUS_LABEL } from '@/lib/admin';
import { downloadSheet, office, pkTime, today, type Period, type Row } from '@/lib/office';
import { btn, btnMain, Field, inputCls, Modal, Panel, Pill, Table, td } from './ui';
import { tx } from '@/lib/lang';

type View = 'riders' | 'stores' | 'collections';

function PeriodPicker({ p, onChange }: { p: Period; onChange: (p: Period) => void }) {
  return (
    <span className="flex flex-wrap items-center gap-2">
      <input type="date" className="h-10 rounded-lg border border-line px-2" value={p.from ?? ''} onChange={(e) => onChange({ ...p, from: e.target.value })} aria-label={tx('From', 'کب سے')} />
      <input type="date" className="h-10 rounded-lg border border-line px-2" value={p.to ?? ''} onChange={(e) => onChange({ ...p, to: e.target.value })} aria-label={tx('To', 'کب تک')} />
    </span>
  );
}

function SheetButton({ path, name, onErr }: { path: string; name: string; onErr: (m: string) => void }) {
  if (!hasPerm('export.run')) return null;
  return <button className={btn} onClick={() => downloadSheet(path, name).catch((e) => onErr((e as Error).message))}>{tx('Excel sheet', 'ایکسل شیٹ')}</button>;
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
      <h1 className="text-3xl font-extrabold tracking-tight">{tx('Ledgers', 'حساب (لیجر)')}</h1>
      <div className="flex flex-wrap gap-2">
        {([['riders', tx('Riders', 'رائیڈرز')], ['stores', tx('Businesses / pharmacies', 'کاروبار / فارمیسیاں')], ['collections', tx('Commission collection', 'کمیشن وصولی')]] as [View, string][])
          .filter(([v]) => v !== 'collections' || hasPerm('finance.view'))
          .map(([v, l]) => (
            <button key={v} onClick={() => setView(v)} className={`h-10 rounded-full border px-4 text-sm font-semibold ${view === v ? 'border-plum bg-plum text-white' : 'border-line bg-white'}`}>{l}</button>
          ))}
      </div>
      {err && <p role="alert" className="rounded-xl bg-red-50 p-3 text-red-700">{err}</p>}

      {view === 'riders' && (
        <Panel title={tx('Each rider\'s account', 'ہر رائیڈر کا حساب')} right={<span className="flex flex-wrap gap-2"><PeriodPicker p={p} onChange={setP} /><button className={btn} onClick={load}>{tx('Show', 'دکھائیں')}</button>
          <SheetButton path={office.sheetPath('/admin/ledgers/riders', p)} name="riders" onErr={setErr} /></span>}>
          {!rows ? <p className="text-black/50">{tx('Loading…', 'لوڈ ہو رہا ہے…')}</p> : (
            <Table head={[tx('Rider', 'رائیڈر'), tx('Deliveries', 'ڈیلیوریز'), tx('Earnings', 'کمائی'), tx('Cash collected', 'کیش لیا'), tx('Cash in hand', 'ابھی پاس کیش'), tx('First pickup', 'پہلا پک اپ'), tx('Last delivery', 'آخری ڈیلیوری'), '']}>
              {rows.map((r) => (
                <tr key={r.rider_id} className="cursor-pointer hover:bg-black/[0.03]" onClick={() => setOpen({ kind: 'rider', id: r.rider_id })}>
                  <td className={td}><b>{r.rider ?? '—'}</b> {r.is_online && <Pill tone="ok">{tx('online', 'آن لائن')}</Pill>}<br /><span className="text-sm text-black/50">{r.phone}</span></td>
                  <td className={td}>{r.deliveries}</td><td className={td}>{rupees(r.earnings)}</td><td className={td}>{rupees(r.cash_collected)}</td>
                  <td className={td}>{rupees(r.cash_in_hand)}</td><td className={`${td} text-sm`}>{pkTime(r.first_pickup)}</td><td className={`${td} text-sm`}>{pkTime(r.last_delivery)}</td>
                  <td className={`${td} text-sm underline`}>{tx('Full account', 'پورا حساب')}</td>
                </tr>
              ))}
            </Table>
          )}
        </Panel>
      )}

      {view === 'stores' && (
        <Panel title={tx('Each business\'s account', 'ہر کاروبار کا حساب')} right={<span className="flex flex-wrap gap-2"><PeriodPicker p={p} onChange={setP} /><button className={btn} onClick={load}>{tx('Show', 'دکھائیں')}</button>
          <SheetButton path={office.sheetPath('/admin/ledgers/stores', p)} name="businesses" onErr={setErr} /></span>}>
          {!rows ? <p className="text-black/50">{tx('Loading…', 'لوڈ ہو رہا ہے…')}</p> : (
            <Table head={[tx('Business', 'کاروبار'), tx('Orders', 'آرڈرز'), tx('Bill', 'بل'), tx('Commission', 'کمیشن'), tx('Service jobs', 'سروس کام'), tx('Balance now', 'ابھی بیلنس'), tx('Payout pending', 'ادائیگی باقی'), '']}>
              {rows.map((r) => (
                <tr key={r.store_id} className="cursor-pointer hover:bg-black/[0.03]" onClick={() => setOpen({ kind: 'store', id: r.store_id })}>
                  <td className={td}><b>{r.store_name}</b><br /><span className="text-sm text-black/50">{r.business_type}{r.has_own_riders ? tx('· own riders', '· اپنے رائیڈر') : ''}</span></td>
                  <td className={td}>{r.orders}</td><td className={td}>{rupees(r.bills)}</td><td className={td}>{rupees(r.commission)}</td>
                  <td className={td}>{r.service_jobs ? `${r.service_jobs} · ${rupees(r.service_commission)}` : '—'}</td>
                  <td className={td}><Balance v={r.balance_now} /></td><td className={td}>{rupees(r.payout_pending)}</td>
                  <td className={`${td} text-sm underline`}>{tx('Full account', 'پورا حساب')}</td>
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
  return v > 0 ? <span className="text-ok">{rupees(v)} {tx('company owes', 'کمپنی دے گی')}</span> : <span className="text-red-700">{rupees(-v)} {tx('to collect from them', 'ان سے لینا ہے')}</span>;
}

function Side({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="fixed inset-0 z-40 flex justify-end bg-black/30" onClick={onClose}>
      <aside role="dialog" aria-label={title} className="h-full w-full max-w-3xl overflow-y-auto bg-white p-5" onClick={(e) => e.stopPropagation()}>
        <div className="mb-3 flex items-start justify-between gap-2"><h2 className="text-2xl font-extrabold">{title}</h2><button className={btn} onClick={onClose}>{tx('Closed', 'بند')}</button></div>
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
    <Side title={d ? tx(`Rider: ${d.rider.name ?? ''}`, `رائیڈر: ${d.rider.name ?? ''}`) : tx('Rider account', 'رائیڈر کا حساب')} onClose={onClose}>
      <div className="mb-3 flex flex-wrap gap-2"><PeriodPicker p={p} onChange={setP} /><button className={btn} onClick={load}>{tx('Show', 'دکھائیں')}</button>
        <SheetButton path={office.sheetPath(`/admin/ledgers/riders/${id}`, p)} name="rider" onErr={setErr} /></div>
      {err && <p role="alert" className="mb-3 rounded-xl bg-red-50 p-3 text-red-700">{err}</p>}
      {!d ? <p className="text-black/50">{tx('Loading…', 'لوڈ ہو رہا ہے…')}</p> : (
        <>
          <p className="mb-3 text-black/60">{d.rider.phone} · {d.rider.vehicle_type} {d.rider.vehicle_reg_no ?? ''}</p>
          <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
            <Stat label={tx('Deliveries', 'ڈیلیوریز')} value={d.summary.deliveries} />
            <Stat label={tx('Earnings', 'کمائی')} value={rupees(d.summary.earnings)} />
            <Stat label={tx('Cash collected (COD)', 'کیش لیا (COD)')} value={rupees(d.summary.cashCollected)} />
            <Stat label={tx('Deposited (verified)', 'جمع کروایا (تصدیق شدہ)')} value={rupees(d.summary.depositedVerified)} />
            <Stat label={tx('Deposit awaiting verification', 'جمع کی تصدیق باقی')} value={rupees(d.summary.depositsPending)} />
            <Stat label={tx('Cash in hand (total)', 'ابھی پاس کیش (کل)')} value={rupees(d.summary.cashInHand)} />
            <Stat label={tx('Payout received', 'ادائیگی ملی')} value={rupees(d.summary.paidOut)} />
            <Stat label={tx('Ledger balance', 'لیجر بیلنس')} value={<Balance v={d.summary.balance} />} />
          </div>
          <h3 className="mt-5 mb-2 font-bold">{tx('Each delivery: picked up where, when, dropped where', 'ہر ڈیلیوری: کہاں سے اٹھایا، کب، کہاں چھوڑا')}</h3>
          <Table head={[tx('Order', 'آرڈر'), tx('Picked up (where / when)', 'اٹھایا (کہاں / کب)'), tx('Dropped (where / when)', 'چھوڑا (کہاں / کب)'), tx('Minutes', 'منٹ'), tx('Cash', 'کیش'), tx('Earnings', 'کمائی'), tx('Cash where', 'کیش کہاں')]}>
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
              <h3 className="mt-5 mb-2 font-bold">{tx('Cash deposits', 'کیش جمع')}</h3>
              <Table head={[tx('When', 'کب'), tx('Rupees', 'روپے'), tx('Method', 'طریقہ'), tx('Status', 'حالت')]}>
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
    <Side title={d ? d.store.store_name : tx('Business account', 'کاروبار کا حساب')} onClose={onClose}>
      <div className="mb-3 flex flex-wrap gap-2"><PeriodPicker p={p} onChange={setP} /><button className={btn} onClick={load}>{tx('Show', 'دکھائیں')}</button>
        <SheetButton path={office.sheetPath(`/admin/ledgers/stores/${id}`, p)} name="business" onErr={setErr} /></div>
      {err && <p role="alert" className="mb-3 rounded-xl bg-red-50 p-3 text-red-700">{err}</p>}
      {!d ? <p className="text-black/50">{tx('Loading…', 'لوڈ ہو رہا ہے…')}</p> : (
        <>
          <p className="mb-3 text-black/60">{d.store.business_type}{d.store.has_own_riders ? tx('· own riders', '· اپنے رائیڈر') : ''}</p>
          <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
            <Stat label={tx('Orders', 'آرڈرز')} value={d.summary.orders} />
            <Stat label={tx('Bill (after discount)', 'بل (ڈسکاؤنٹ کے بعد)')} value={rupees(d.summary.bills)} />
            <Stat label={tx('Commission deducted', 'کمیشن کٹا')} value={rupees(d.summary.commission)} />
            <Stat label={tx('Business share', 'کاروبار کا حصہ')} value={rupees(d.summary.yourShare)} />
            <Stat label={tx('Service jobs', 'سروس کام')} value={`${d.summary.serviceJobs} · ${rupees(d.summary.serviceCommission)}`} />
            <Stat label={tx('Cash held by business', 'کیش کاروبار کے پاس')} value={rupees(d.summary.cashAtBusiness)} />
            <Stat label={tx('Payout sheet pending', 'ادائیگی شیٹ باقی')} value={rupees(d.summary.payoutSheetsPending)} />
            <Stat label={tx('Balance now', 'ابھی بیلنس')} value={<Balance v={d.summary.balanceNow} />} />
          </div>
          <h3 className="mt-5 mb-2 font-bold">{tx('Orders', 'آرڈرز')}</h3>
          <Table head={[tx('Order', 'آرڈر'), tx('When', 'کب'), tx('Bill', 'بل'), tx('Commission', 'کمیشن'), tx('Business share', 'کاروبار کا حصہ'), tx('Cash where', 'کیش کہاں')]}>
            {d.orders.map((x: Row) => (
              <tr key={x.order_number}><td className={td}>{x.order_number}</td><td className={`${td} text-sm`}>{pkTime(x.delivered_at)}</td><td className={td}>{rupees(x.bill)}</td>
                <td className={td}>{rupees(x.commission)} ({x.commission_percent}%)</td><td className={td}>{rupees(x.your_share)}</td><td className={`${td} text-sm`}>{x.cash_with}</td></tr>
            ))}
          </Table>
          {d.payouts.length > 0 && (
            <>
              <h3 className="mt-5 mb-2 font-bold">{tx('Payouts', 'ادائیگیاں')}</h3>
              <Table head={[tx('Period', 'مدت'), tx('Rupees', 'روپے'), tx('Status', 'حالت'), tx('Transfer', 'ٹرانسفر')]}>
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
      <Panel title={tx('Businesses to collect commission from', 'کاروبار جن سے کمیشن لینا ہے') + (d ? tx(` · total ${rupees(d.total)}`, ` · کل ${rupees(d.total)}`) : '')}>
        {!d ? <p className="text-black/50">{tx('Loading…', 'لوڈ ہو رہا ہے…')}</p> : d.owed.length === 0 ? <p className="text-black/50">{tx('Nothing to collect from anyone.', 'کسی سے کچھ لینا باقی نہیں۔')}</p> : (
          <Table head={[tx('Business', 'کاروبار'), tx('Type', 'قسم'), tx('Phone', 'فون'), tx('To collect', 'لینا ہے'), tx('Last collection', 'آخری وصولی'), '']}>
            {d.owed.map((x) => (
              <tr key={x.store_id}>
                <td className={`${td} font-semibold`}>{x.store_name}</td><td className={td}>{x.business_type}</td><td className={td}>{x.business_phone ?? '—'}</td>
                <td className={`${td} text-red-700`}>{rupees(x.owes)}</td><td className={`${td} text-sm`}>{pkTime(x.last_collected_at)}</td>
                <td className={td}>{hasPerm('finance.act') && <button className="underline" onClick={() => { setF({ amount: String(x.owes), method: 'cash', referenceNo: '', note: '' }); setForm({ storeId: x.store_id, name: x.store_name, owes: x.owes }); }}>{tx('Record collection', 'وصولی لکھیں')}</button>}</td>
              </tr>
            ))}
          </Table>
        )}
      </Panel>
      {d && d.recent.length > 0 && (
        <Panel title={tx('Past collections', 'پچھلی وصولیاں')}>
          <Table head={[tx('When', 'کب'), tx('Business', 'کاروبار'), tx('Rupees', 'روپے'), tx('Method', 'طریقہ'), tx('Reference', 'حوالہ'), tx('By whom', 'کس نے')]}>
            {d.recent.map((x) => <tr key={x.id}><td className={td}>{pkTime(x.created_at)}</td><td className={td}>{x.store_name}</td><td className={td}>{rupees(x.amount)}</td><td className={td}>{x.method}</td><td className={td}>{x.reference_no ?? '—'}</td><td className={td}>{x.by_name ?? '—'}</td></tr>)}
          </Table>
        </Panel>
      )}
      {form && (
        <Modal title={tx(`Collection: ${form.name}`, `وصولی: ${form.name}`)}>
          <p className="mb-3 text-sm text-black/60">{tx('To collect:', 'لینا ہے:')} {rupees(form.owes)}{tx('. You can\'t record more than this.', '۔ اس سے زیادہ نہیں لکھ سکتے۔')}</p>
          <div className="space-y-3">
            <Field label={tx('Rupees', 'روپے')}><input className={inputCls} inputMode="decimal" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} aria-label={tx('Rupees', 'روپے')} /></Field>
            <Field label={tx('Method', 'طریقہ')}>
              <select className={inputCls} value={f.method} onChange={(e) => setF({ ...f, method: e.target.value })} aria-label={tx('Method', 'طریقہ')}>
                <option value="cash">{tx('Cash', 'کیش')}</option><option value="bank">{tx('Bank transfer', 'بینک ٹرانسفر')}</option><option value="jazzcash">{tx('JazzCash', 'جاز کیش')}</option><option value="easypaisa">{tx('Easypaisa', 'ایزی پیسہ')}</option>
              </select>
            </Field>
            <Field label={tx('Reference / receipt number', 'حوالہ / رسید نمبر')}><input className={inputCls} value={f.referenceNo} onChange={(e) => setF({ ...f, referenceNo: e.target.value })} aria-label={tx('Reference', 'حوالہ')} /></Field>
            <Field label={tx('Note', 'نوٹ')}><input className={inputCls} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} aria-label={tx('Note', 'نوٹ')} /></Field>
          </div>
          <div className="mt-4 flex gap-2">
            <button className={btnMain} onClick={() => office.collect({ storeId: form.storeId, amount: Number(f.amount), method: f.method, referenceNo: f.referenceNo || undefined, note: f.note || undefined })
              .then(() => { setForm(null); void load(); }).catch((e) => onErr((e as Error).message))}>{tx('Save', 'محفوظ کریں')}</button>
            <button className={btn} onClick={() => setForm(null)}>{tx('Back', 'واپس')}</button>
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
      <aside role="dialog" aria-label={tx('Order history', 'آرڈر کی کہانی')} className="h-full w-full max-w-xl overflow-y-auto bg-white p-5" onClick={(e) => e.stopPropagation()}>
        <div className="mb-3 flex items-start justify-between gap-2"><h2 className="text-2xl font-extrabold">{d?.order_number ?? tx('Order', 'آرڈر')}</h2><button className={btn} onClick={onClose}>{tx('Closed', 'بند')}</button></div>
        {err && <p role="alert" className="rounded-xl bg-red-50 p-3 text-red-700">{err}</p>}
        {d && (
          <div className="space-y-4 text-[15px]">
            <p><Pill>{STATUS_LABEL[d.status] ?? d.status}</Pill> {d.payment_method} · {d.delivery_mode === 'platform_rider' ? tx('company rider', 'کمپنی رائیڈر') : tx('business\'s own rider', 'کاروبار کا رائیڈر')}</p>
            <div className="grid gap-2 md:grid-cols-2">
              <Stat label={tx('Customer', 'کسٹمر')} value={<span className="text-base">{d.customer_name ?? '—'}<br /><span className="text-sm font-normal text-black/55">{d.customer_phone}</span></span>} />
              <Stat label={tx('Business (as shown to customer)', 'کاروبار (کسٹمر کو دکھا)')} value={<span className="text-base">{d.store_name}<br /><span className="text-sm font-normal text-black/55">{d.shown_to_customer_as}</span></span>} />
              <Stat label={tx('Rider', 'رائیڈر')} value={<span className="text-base">{d.rider_name ?? '—'}</span>} />
              <Stat label={tx('Address', 'پتہ')} value={<span className="text-base font-normal">{d.delivery_address ?? '—'}</span>} />
            </div>
            {d.money && (
              <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
                <Stat label={tx('Customer paid', 'کسٹمر نے دیا')} value={rupees(d.money.customerPaid)} /><Stat label={tx('Business share', 'کاروبار کا حصہ')} value={rupees(d.money.businessShare)} />
                <Stat label={tx('Rider earning', 'رائیڈر کی کمائی')} value={rupees(d.money.riderEarning)} /><Stat label={tx('Company income', 'کمپنی کی آمدنی')} value={rupees(d.money.companyIncome)} />
              </div>
            )}
            <div>
              <h3 className="mb-1 font-bold">{tx('Timeline', 'وقت کے حساب سے')}</h3>
              <ol className="space-y-1">
                {d.steps.map((s: Row, i: number) => (
                  <li key={i} className="flex gap-3 border-b border-line py-1"><span className="w-36 shrink-0 text-sm text-black/55">{pkTime(s.created_at)}</span>
                    <span>{STATUS_LABEL[s.to_status] ?? s.to_status}{s.by_name ? ` · ${s.by_name}` : ''}{s.note ? ` · ${s.note}` : ''}</span></li>
                ))}
              </ol>
            </div>
            {d.handovers.length > 0 && <p className="text-sm">{tx('Pharmacy changed:', 'فارمیسی بدلی:')} {d.handovers.map((h: Row) => `${h.from_store} → ${h.to_store ?? '?'} (${h.reason})`).join(' · ')}</p>}
            <Table head={[tx('Item', 'چیز'), tx('Quantity', 'تعداد'), tx('Price', 'قیمت')]}>
              {d.items.map((x: Row, i: number) => <tr key={i}><td className={td}>{x.product_name} {x.variant_label ?? ''}</td><td className={td}>{x.quantity}</td><td className={td}>{rupees(x.line_total)}</td></tr>)}
            </Table>
            {d.tickets.length > 0 && <p className="text-sm">{tx('Complaints:', 'شکایات:')} {d.tickets.map((t: Row) => `${t.ticket_number} (${t.status})`).join(', ')}</p>}
            {d.notes.length > 0 && <div className="text-sm">{d.notes.map((n: Row, i: number) => <p key={i}>{pkTime(n.created_at)} · {n.author ?? ''}: {n.body}</p>)}</div>}
          </div>
        )}
      </aside>
    </div>
  );
}
