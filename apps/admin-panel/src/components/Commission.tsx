'use client';
import { useEffect, useState } from 'react';
import { hasPerm } from '@/lib/api';
import { rupees } from '@/lib/admin';
import { daysAgo, downloadSheet, office, pkTime, today, type Row } from '@/lib/office';
import { btn, btnMain, Field, inputCls, Panel, Pill, Table, td } from './ui';

const SOURCE: Record<string, string> = {
  store_plan: 'Is karobar ka apna rule', store_rate: 'Karobar par likha %', type_plan: 'Qisam ka rule', city_type: 'Sheher ka %', type_default: 'Qisam ka default',
};
const STATE_TONE: Record<string, 'ok' | 'warn' | 'mut'> = { 'chal raha': 'ok', 'aane wala': 'warn', khatam: 'mut', band: 'mut' };

/**
 * One form for all commission: a rule for a whole business type (e.g. every pharmacy) or for one business.
 * A rule is never edited: a new one is added and the old one ended, so old orders keep the commission they were made with.
 */
export function Commission() {
  const canEdit = hasPerm('commission.manage');
  const [data, setData] = useState<{ types: Row[]; plans: Row[] } | null>(null);
  const [businesses, setBusinesses] = useState<Row[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [f, setF] = useState({ scope: 'type', verticalId: '', storeId: '', commissionType: 'percent', rate: '', fixedAmount: '', minAmount: '', maxAmount: '', validFrom: '', validTo: '', note: '' });
  const [check, setCheck] = useState({ storeId: '', amount: '1000' });
  const [preview, setPreview] = useState<Row | null>(null);
  const [period, setPeriod] = useState({ from: daysAgo(29), to: today() });
  const [report, setReport] = useState<Row | null>(null);

  const load = () => office.commission().then(setData).catch((e) => setErr((e as Error).message));
  useEffect(() => {
    void load();
    office.stores({ from: today(), to: today() }).then((r) => setBusinesses(r.stores ?? [])).catch(() => {});
  }, []);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const num = (v: string) => (v.trim() === '' ? null : Number(v));

  const save = () => {
    setErr(null); setMsg(null);
    office.addPlan({
      scope: f.scope, verticalId: f.scope === 'type' ? num(f.verticalId) : undefined, storeId: f.scope === 'store' ? f.storeId : undefined,
      commissionType: f.commissionType, rate: num(f.rate) ?? 0, fixedAmount: num(f.fixedAmount) ?? 0,
      minAmount: num(f.minAmount), maxAmount: num(f.maxAmount), validFrom: f.validFrom || undefined, validTo: f.validTo || null, note: f.note || undefined,
    }).then(() => { setMsg('Naya commission rule lag gaya. Naye orders par lagega; purane orders ka commission wahi rahega.'); void load(); })
      .catch((e) => setErr((e as Error).message));
  };
  const end = (p: Row, action: 'end_now' | 'switch_off') => {
    if (!window.confirm(action === 'end_now' ? 'Yeh rule abhi khatam karein?' : 'Yeh rule band karein?')) return;
    office.endPlan(p.id, action).then(() => { setMsg('Rule khatam. Ab us se pehle wala rule lagega.'); void load(); }).catch((e) => setErr((e as Error).message));
  };

  return (
    <div className="space-y-4">
      <h1 className="text-3xl font-extrabold tracking-tight">Commission</h1>
      <p className="max-w-3xl text-black/60">
        Commission hamesha bill par lagta hai jo discount ke baad bachta hai. Tarteeb: pehle karobar ka apna rule, phir karobar par likha %,
        phir us qisam ka rule, phir sheher ka %, phir qisam ka default.
      </p>
      {err && <p role="alert" className="rounded-xl bg-red-50 p-3 text-red-700">{err}</p>}
      {msg && <p className="rounded-xl bg-okbg p-3 text-ok">{msg}</p>}

      {canEdit && (
        <Panel title="Naya commission rule">
          <div className="grid gap-3 md:grid-cols-3">
            <Field label="Kis par">
              <select className={inputCls} value={f.scope} onChange={set('scope')} aria-label="Kis par">
                <option value="type">Poori qisam (jaise sab pharmacies)</option>
                <option value="store">Sirf aik karobar</option>
              </select>
            </Field>
            {f.scope === 'type' ? (
              <Field label="Karobar ki qisam">
                <select className={inputCls} value={f.verticalId} onChange={set('verticalId')} aria-label="Karobar ki qisam">
                  <option value="">Chunein</option>
                  {data?.types.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                </select>
              </Field>
            ) : (
              <Field label="Karobar">
                <select className={inputCls} value={f.storeId} onChange={set('storeId')} aria-label="Karobar">
                  <option value="">Chunein</option>
                  {businesses.map((b) => <option key={b.store_id} value={b.store_id}>{b.store_name} ({b.business_type})</option>)}
                </select>
              </Field>
            )}
            <Field label="Kis tarah">
              <select className={inputCls} value={f.commissionType} onChange={set('commissionType')} aria-label="Commission ki qisam">
                <option value="percent">Bill ka percent (%)</option>
                <option value="fixed">Har order par fixed rupay</option>
              </select>
            </Field>
            {f.commissionType === 'percent'
              ? <Field label="Percent"><input className={inputCls} inputMode="decimal" value={f.rate} onChange={set('rate')} placeholder="8" aria-label="Percent" /></Field>
              : <Field label="Rupay har order"><input className={inputCls} inputMode="decimal" value={f.fixedAmount} onChange={set('fixedAmount')} placeholder="50" aria-label="Fixed rupay" /></Field>}
            <Field label="Kam se kam (rupay)" hint="Khaali = koi had nahi"><input className={inputCls} inputMode="decimal" value={f.minAmount} onChange={set('minAmount')} aria-label="Kam se kam" /></Field>
            <Field label="Zyada se zyada (rupay)" hint="Khaali = koi had nahi"><input className={inputCls} inputMode="decimal" value={f.maxAmount} onChange={set('maxAmount')} aria-label="Zyada se zyada" /></Field>
            <Field label="Kab se" hint="Khaali = abhi se"><input type="date" className={inputCls} value={f.validFrom} onChange={set('validFrom')} aria-label="Kab se" /></Field>
            <Field label="Kab tak" hint="Khaali = jab tak band na karein"><input type="date" className={inputCls} value={f.validTo} onChange={set('validTo')} aria-label="Kab tak" /></Field>
            <Field label="Note (wajah)"><input className={inputCls} value={f.note} onChange={set('note')} placeholder="Pehle 3 mahine 5%" aria-label="Note" /></Field>
          </div>
          <button className={`${btnMain} mt-4`} onClick={save}>Rule lagayein</button>
        </Panel>
      )}

      <Panel title="Check karein: kisi karobar par kitna commission">
        <div className="flex flex-wrap items-end gap-2">
          <Field label="Karobar" className="min-w-[260px]">
            <select className={inputCls} value={check.storeId} onChange={(e) => setCheck({ ...check, storeId: e.target.value })} aria-label="Check karobar">
              <option value="">Chunein</option>
              {businesses.map((b) => <option key={b.store_id} value={b.store_id}>{b.store_name}</option>)}
            </select>
          </Field>
          <Field label="Bill (rupay)"><input className={inputCls} inputMode="decimal" value={check.amount} onChange={(e) => setCheck({ ...check, amount: e.target.value })} aria-label="Bill" /></Field>
          <button className={btn} disabled={!check.storeId}
            onClick={() => office.commissionPreview(check.storeId, Number(check.amount) || 0).then(setPreview).catch((e) => setErr((e as Error).message))}>Check</button>
        </div>
        {preview && (
          <p className="mt-3 rounded-xl bg-black/5 p-3">
            <b>{preview.store}</b>: bill {rupees(preview.bill)} par commission <b>{rupees(preview.commission)}</b> ({preview.effectivePercent}%),
            karobar ko {rupees(preview.businessGets)}. Rule: {SOURCE[preview.rule?.source] ?? preview.rule?.source}.
          </p>
        )}
      </Panel>

      <Panel title="Har qisam ka default">
        <Table head={['Qisam', 'Default', 'Karobar', 'Chalu']}>
          {data?.types.map((t) => (
            <tr key={t.id}>
              <td className={td}>{t.name}</td>
              <td className={td}>{t.commission_type === 'fixed' ? rupees(t.default_fixed) : `${t.default_rate}%`}</td>
              <td className={td}>{t.businesses}</td>
              <td className={td}>{t.is_active ? <Pill tone="ok">on</Pill> : <Pill>off</Pill>}</td>
            </tr>
          ))}
        </Table>
      </Panel>

      <Panel title="Sab rules (purane bhi)">
        {!data ? <p className="text-black/50">Load ho raha hai…</p> : data.plans.length === 0 ? <p className="text-black/50">Abhi koi rule nahi. Default lag raha hai.</p> : (
          <Table head={['Kis par', 'Commission', 'Had', 'Kab se / tak', 'Halat', 'Kis ne', '']}>
            {data.plans.map((p) => (
              <tr key={p.id}>
                <td className={td}>{p.scope === 'store' ? <><b>{p.store_name}</b><br /><span className="text-sm text-black/50">{p.type_name}</span></> : <b>{p.type_name} (sab)</b>}</td>
                <td className={td}>{p.commission_type === 'fixed' ? rupees(p.fixed_amount) : `${p.rate}%`}</td>
                <td className={`${td} text-sm`}>{p.min_amount != null ? `kam se kam ${rupees(p.min_amount)}` : ''}{p.max_amount != null ? ` · zyada se zyada ${rupees(p.max_amount)}` : ''}</td>
                <td className={`${td} text-sm`}>{pkTime(p.valid_from)} → {p.valid_to ? pkTime(p.valid_to) : 'jab tak band na ho'}</td>
                <td className={td}><Pill tone={STATE_TONE[p.state] ?? 'mut'}>{p.state}</Pill></td>
                <td className={`${td} text-sm`}>{p.created_by_name ?? '—'}{p.note ? <><br /><span className="text-black/50">{p.note}</span></> : null}</td>
                <td className={td}>
                  {canEdit && (p.state === 'chal raha' || p.state === 'aane wala') && (
                    <span className="flex gap-2 text-sm">
                      <button className="underline" onClick={() => end(p, 'end_now')}>Abhi khatam</button>
                      <button className="text-red-700 underline" onClick={() => end(p, 'switch_off')}>Band</button>
                    </span>
                  )}
                </td>
              </tr>
            ))}
          </Table>
        )}
      </Panel>

      <Panel title="Commission ki aamdani"
        right={<div className="flex flex-wrap items-center gap-2">
          <input type="date" className="h-10 rounded-lg border border-line px-2" value={period.from} onChange={(e) => setPeriod({ ...period, from: e.target.value })} aria-label="Kab se" />
          <input type="date" className="h-10 rounded-lg border border-line px-2" value={period.to} onChange={(e) => setPeriod({ ...period, to: e.target.value })} aria-label="Kab tak" />
          <button className={btn} onClick={() => office.commissionReport(period).then(setReport).catch((e) => setErr((e as Error).message))}>Dikhayein</button>
          {hasPerm('export.run') && <button className={btn} onClick={() => downloadSheet(office.commissionReportPath(period), 'commission').catch((e) => setErr((e as Error).message))}>Excel sheet</button>}
        </div>}>
        {report ? (
          <>
            <p className="mb-2 text-lg">Kul commission: <b>{rupees(report.total)}</b></p>
            <Table head={['Qisam', 'Orders', 'Service kaam', 'Bill', 'Commission']}>
              {report.byType.map((x: Row) => (
                <tr key={x.business_type}><td className={td}>{x.business_type}</td><td className={td}>{x.orders}</td><td className={td}>{x.service_jobs}</td>
                  <td className={td}>{rupees(x.bills)}</td><td className={td}>{rupees(x.commission)}</td></tr>
              ))}
            </Table>
          </>
        ) : <p className="text-black/50">Tareekhein chun kar &quot;Dikhayein&quot; dabayein.</p>}
      </Panel>
    </div>
  );
}
