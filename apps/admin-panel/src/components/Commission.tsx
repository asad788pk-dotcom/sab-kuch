'use client';
import { useEffect, useState } from 'react';
import { hasPerm } from '@/lib/api';
import { rupees } from '@/lib/admin';
import { addMonths, daysAgo, downloadSheet, office, pkTime, today, type Row } from '@/lib/office';
import { TermsPanel } from './Terms';
import { btn, btnMain, Field, inputCls, Panel, Pill, Table, td } from './ui';
import { tx } from '@/lib/lang';

/** Which rule gave the commission: the API sends 'plan:all:7', 'plan:store:12', 'store', 'plan:type:3', 'city', 'type'. */
const SOURCE: Record<string, string> = {
  all: tx('Rule for all businesses', 'سب کاروباروں کا اصول'), 'plan:store': tx('This business\'s own rule', 'اس کاروبار کا اپنا اصول'), store: tx('% set on the business', 'کاروبار پر لکھا %'),
  'plan:type': tx('Business type rule', 'قسم کا اصول'), city: tx('City %', 'شہر کا %'), type: tx('Business type default', 'قسم کا ڈیفالٹ'), default: tx('Default', 'ڈیفالٹ'),
};
const sourceLabel = (src?: string) => { const k = String(src ?? ''); return SOURCE[k.startsWith('plan:all') ? 'all' : k.replace(/:\d+$/, '')] ?? k; };
const ruleText = (r?: Row) => (!r ? '' : r.type === 'fixed' ? tx(`${rupees(r.fixed)} per order`, `ہر آرڈر پر ${rupees(r.fixed)}`) : `${r.rate}%`);
const STATE_TONE: Record<string, 'ok' | 'warn' | 'mut'> = { active: 'ok', upcoming: 'warn', ended: 'mut', off: 'mut' };
const STATE_LABEL: Record<string, string> = { active: tx('Active', 'چل رہا'), upcoming: tx('Upcoming', 'آنے والا'), ended: tx('Ended', 'ختم'), off: tx('Off', 'بند') };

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
  const [launch, setLaunch] = useState({ months: '6', later: '' });
  const launchEnd = addMonths(today(), Math.max(1, Math.min(24, Number(launch.months) || 6)));
  /**
   * Launch offer in one press: 0% for every business from now until the end date, and (if a rate is written) that
   * rate for every business from the end date on. Two plain rules, so they show in the list and can be ended like any other.
   */
  const launchOffer = async () => {
    setErr(null); setMsg(null);
    const months = Math.max(1, Math.min(24, Number(launch.months) || 6));
    const later = launch.later.trim() === '' ? null : Number(launch.later);
    if (later != null && !(later >= 0 && later < 100)) { setErr(tx('Write the later commission as a percent, e.g. 5.', 'بعد کا کمیشن فیصد میں لکھیں، جیسے 5۔')); return; }
    const ask = later == null
      ? tx(`0% commission for all businesses until ${launchEnd}. After that each type's normal commission applies. Add?`, `${launchEnd} تک سب کاروباروں پر 0% کمیشن۔ اس کے بعد ہر قسم کا عام کمیشن لگے گا۔ لگائیں؟`)
      : tx(`0% commission for all businesses until ${launchEnd}, then ${later}% from ${launchEnd}. Add?`, `${launchEnd} تک سب کاروباروں پر 0% کمیشن، پھر ${launchEnd} سے ${later}%۔ لگائیں؟`);
    if (!window.confirm(ask)) return;
    try {
      await office.addPlan({ scope: 'all', cityId: null, commissionType: 'percent', rate: 0, fixedAmount: 0, minAmount: null, maxAmount: null,
        validTo: launchEnd, note: tx(`Launch offer: 0% for ${months} months`, `لانچ آفر: ${months} مہینے 0%`) });
      if (later != null) {
        await office.addPlan({ scope: 'all', cityId: null, commissionType: 'percent', rate: later, fixedAmount: 0, minAmount: null, maxAmount: null,
          validFrom: launchEnd, validTo: null, note: tx(`After the launch offer: ${later}%`, `لانچ آفر کے بعد: ${later}%`) });
      }
      setMsg(tx('Launch offer added. You can see both rules in the list below.', 'لانچ آفر لگ گئی۔ نیچے فہرست میں اصول دیکھ سکتے ہیں۔'));
    } catch (e) { setErr((e as Error).message); }
    void load();
  };
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const num = (v: string) => (v.trim() === '' ? null : Number(v));

  const save = () => {
    setErr(null); setMsg(null);
    office.addPlan({
      scope: f.scope, cityId: null, verticalId: f.scope === 'type' ? num(f.verticalId) : undefined, storeId: f.scope === 'store' ? f.storeId : undefined,
      commissionType: f.commissionType, rate: num(f.rate) ?? 0, fixedAmount: num(f.fixedAmount) ?? 0,
      minAmount: num(f.minAmount), maxAmount: num(f.maxAmount), validFrom: f.validFrom || undefined, validTo: f.validTo || null, note: f.note || undefined,
    }).then(() => { setMsg(tx('New commission rule added. It applies to new orders; old orders keep their commission.', 'نیا کمیشن اصول لگ گیا۔ نئے آرڈرز پر لگے گا؛ پرانے آرڈرز کا کمیشن وہی رہے گا۔')); void load(); })
      .catch((e) => setErr((e as Error).message));
  };
  const end = (p: Row, action: 'end_now' | 'switch_off') => {
    if (!window.confirm(action === 'end_now' ? tx('End this rule now?', 'یہ اصول ابھی ختم کریں؟') : tx('Turn off this rule?', 'یہ اصول بند کریں؟'))) return;
    office.endPlan(p.id, action).then(() => { setMsg(tx('Rule ended. The rule before it now applies.', 'اصول ختم۔ اب اس سے پہلے والا اصول لگے گا۔')); void load(); }).catch((e) => setErr((e as Error).message));
  };

  return (
    <div className="space-y-4">
      <h1 className="text-3xl font-extrabold tracking-tight">{tx('Commission', 'کمیشن')}</h1>
      <p className="max-w-3xl text-black/60">
        {tx('Commission is always on the bill left after discount. Order: a rule for all businesses (while it runs, it comes first), then the business\'s own rule, then the % set on the business, then the business type rule, then the city %, then the business type default.', 'کمیشن ہمیشہ اس بل پر لگتا ہے جو ڈسکاؤنٹ کے بعد بچتا ہے۔ ترتیب: سب کاروباروں کا اصول (جب تک چلے، سب سے پہلے)، پھر کاروبار کا اپنا اصول، پھر کاروبار پر لکھا %، پھر اس قسم کا اصول، پھر شہر کا %، پھر قسم کا ڈیفالٹ۔')}
      </p>
      {err && <p role="alert" className="rounded-xl bg-red-50 p-3 text-red-700">{err}</p>}
      {msg && <p className="rounded-xl bg-okbg p-3 text-ok">{msg}</p>}

      {canEdit && (
        <Panel title={tx('Launch offer: 0% commission', 'لانچ آفر: 0% کمیشن')}>
          <p className="mb-3 max-w-3xl text-sm text-black/55">
            {tx('No commission for every business for the months you choose, starting now. Write a later % to start it by itself when the offer ends; leave it empty and each business type\'s normal commission applies then. Tell businesses the date well before it.',
              'آپ کے چنے ہوئے مہینوں تک ہر کاروبار پر کوئی کمیشن نہیں، ابھی سے۔ بعد کا % لکھیں تو آفر ختم ہوتے ہی خود لگ جائے گا؛ خالی چھوڑیں تو اس وقت ہر قسم کا عام کمیشن لگے گا۔ کاروباروں کو یہ تاریخ کافی پہلے بتا دیں۔')}
          </p>
          <div className="flex flex-wrap items-end gap-3">
            <Field label={tx('Months', 'کتنے مہینے')}><input className={inputCls} inputMode="numeric" value={launch.months} onChange={(e) => setLaunch({ ...launch, months: e.target.value })} aria-label={tx('Months', 'کتنے مہینے')} /></Field>
            <Field label={tx('Commission after it (%)', 'اس کے بعد کمیشن (%)')} hint={tx('Empty = type\'s normal commission', 'خالی = قسم کا عام کمیشن')}><input className={inputCls} inputMode="decimal" value={launch.later} onChange={(e) => setLaunch({ ...launch, later: e.target.value })} placeholder="5" aria-label={tx('Commission after', 'بعد کا کمیشن')} /></Field>
            <div className="pb-2 text-sm text-black/60">{tx(`0% until ${launchEnd}`, `${launchEnd} تک 0%`)}</div>
            <button className={btnMain} onClick={launchOffer}>{tx('Add launch offer', 'لانچ آفر لگائیں')}</button>
          </div>
        </Panel>
      )}

      {canEdit && (
        <Panel title={tx('New commission rule', 'نیا کمیشن اصول')}>
          <p className="mb-3 text-sm text-black/55">
            {tx('To start commission later, add another rule with a later "From" date (for example 5% from 1 March). The 0% rule then needs an end date of that same day, or end it with "End now" when the time comes.',
              'بعد میں کمیشن شروع کرنا ہو تو ایک اور اصول بعد کی "کب سے" تاریخ کے ساتھ لگائیں (جیسے 1 مارچ سے 5%)۔ 0% والے اصول کی "کب تک" اسی دن کی رکھیں، یا وقت آنے پر "ابھی ختم" دبا دیں۔')}
          </p>
          <div className="grid gap-3 md:grid-cols-3">
            <Field label={tx('Applies to', 'کس پر')}>
              <select className={inputCls} value={f.scope} onChange={set('scope')} aria-label={tx('Applies to', 'کس پر')}>
                <option value="all">{tx('All businesses (every type, every shop)', 'سب کاروبار (ہر قسم، ہر دکان)')}</option>
                <option value="type">{tx('A whole business type (e.g. all pharmacies)', 'پوری قسم (جیسے سب فارمیسیاں)')}</option>
                <option value="store">{tx('One business only', 'صرف ایک کاروبار')}</option>
              </select>
            </Field>
            {f.scope === 'all' ? (
              <Field label={tx('Which', 'کون سے')}><p className="py-2 text-sm text-black/60">{tx('Every business. While this rule runs it comes before every other rule.', 'ہر کاروبار۔ جب تک یہ اصول چلے، باقی سب اصولوں سے پہلے لگے گا۔')}</p></Field>
            ) : f.scope === 'type' ? (
              <Field label={tx('Business type', 'کاروبار کی قسم')}>
                <select className={inputCls} value={f.verticalId} onChange={set('verticalId')} aria-label={tx('Business type', 'کاروبار کی قسم')}>
                  <option value="">{tx('Choose', 'چنیں')}</option>
                  {data?.types.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                </select>
              </Field>
            ) : (
              <Field label={tx('Business', 'کاروبار')}>
                <select className={inputCls} value={f.storeId} onChange={set('storeId')} aria-label={tx('Business', 'کاروبار')}>
                  <option value="">{tx('Choose', 'چنیں')}</option>
                  {businesses.map((b) => <option key={b.store_id} value={b.store_id}>{b.store_name} ({b.business_type})</option>)}
                </select>
              </Field>
            )}
            <Field label={tx('How', 'کس طرح')}>
              <select className={inputCls} value={f.commissionType} onChange={set('commissionType')} aria-label={tx('Commission type', 'کمیشن کی قسم')}>
                <option value="percent">{tx('Percent of bill (%)', 'بل کا فیصد (%)')}</option>
                <option value="fixed">{tx('Fixed rupees per order', 'ہر آرڈر پر مقررہ روپے')}</option>
              </select>
            </Field>
            {f.commissionType === 'percent'
              ? <Field label={tx('Percent', 'فیصد')}><input className={inputCls} inputMode="decimal" value={f.rate} onChange={set('rate')} placeholder="8" aria-label={tx('Percent', 'فیصد')} /></Field>
              : <Field label={tx('Rupees per order', 'روپے ہر آرڈر')}><input className={inputCls} inputMode="decimal" value={f.fixedAmount} onChange={set('fixedAmount')} placeholder="50" aria-label={tx('Fixed rupees', 'مقررہ روپے')} /></Field>}
            <Field label={tx('Minimum (rupees)', 'کم از کم (روپے)')} hint={tx('Empty = no limit', 'خالی = کوئی حد نہیں')}><input className={inputCls} inputMode="decimal" value={f.minAmount} onChange={set('minAmount')} aria-label={tx('Minimum', 'کم از کم')} /></Field>
            <Field label={tx('Maximum (rupees)', 'زیادہ سے زیادہ (روپے)')} hint={tx('Empty = no limit', 'خالی = کوئی حد نہیں')}><input className={inputCls} inputMode="decimal" value={f.maxAmount} onChange={set('maxAmount')} aria-label={tx('Maximum', 'زیادہ سے زیادہ')} /></Field>
            <Field label={tx('From', 'کب سے')} hint={tx('Empty = from now', 'خالی = ابھی سے')}><input type="date" className={inputCls} value={f.validFrom} onChange={set('validFrom')} aria-label={tx('From', 'کب سے')} /></Field>
            <Field label={tx('To', 'کب تک')} hint={tx('Empty = until turned off', 'خالی = جب تک بند نہ کریں')}><input type="date" className={inputCls} value={f.validTo} onChange={set('validTo')} aria-label={tx('To', 'کب تک')} /></Field>
            <Field label={tx('Note (reason)', 'نوٹ (وجہ)')}><input className={inputCls} value={f.note} onChange={set('note')} placeholder={tx('First 3 months 5%', 'پہلے 3 مہینے 5%')} aria-label={tx('Note', 'نوٹ')} /></Field>
          </div>
          <button className={`${btnMain} mt-4`} onClick={save}>{tx('Add rule', 'اصول لگائیں')}</button>
        </Panel>
      )}

      <Panel title={tx('Check: how much commission on a business', 'چیک کریں: کسی کاروبار پر کتنا کمیشن')}>
        <div className="flex flex-wrap items-end gap-2">
          <Field label={tx('Business', 'کاروبار')} className="min-w-[260px]">
            <select className={inputCls} value={check.storeId} onChange={(e) => setCheck({ ...check, storeId: e.target.value })} aria-label={tx('Business to check', 'چیک کاروبار')}>
              <option value="">{tx('Choose', 'چنیں')}</option>
              {businesses.map((b) => <option key={b.store_id} value={b.store_id}>{b.store_name}</option>)}
            </select>
          </Field>
          <Field label={tx('Bill (rupees)', 'بل (روپے)')}><input className={inputCls} inputMode="decimal" value={check.amount} onChange={(e) => setCheck({ ...check, amount: e.target.value })} aria-label={tx('Bill', 'بل')} /></Field>
          <button className={btn} disabled={!check.storeId}
            onClick={() => office.commissionPreview(check.storeId, Number(check.amount) || 0).then(setPreview).catch((e) => setErr((e as Error).message))}>{tx('Check', 'چیک')}</button>
        </div>
        {preview && (
          <p className="mt-3 rounded-xl bg-black/5 p-3">
            <b>{preview.store}</b>{tx(': bill', ': بل')} {rupees(preview.bill)} {tx('commission', 'پر کمیشن')} <b>{rupees(preview.commission)}</b> ({preview.effectivePercent}{tx('%), business gets', '%)، کاروبار کو')} {rupees(preview.businessGets)}{tx('. Rule:', '۔ اصول:')} {sourceLabel(preview.rule?.source)}.
            {preview.next && <><br />{tx(`From ${pkTime(preview.next.from)}: ${ruleText(preview.next.rule)}, commission ${rupees(preview.next.commission)} on this bill.`, `${pkTime(preview.next.from)} سے: ${ruleText(preview.next.rule)}، اس بل پر کمیشن ${rupees(preview.next.commission)}۔`)}</>}
          </p>
        )}
      </Panel>

      <Panel title={tx('Default for each business type', 'ہر قسم کا ڈیفالٹ')}>
        <Table head={[tx('Type', 'قسم'), tx('Default', 'ڈیفالٹ'), tx('Business', 'کاروبار'), tx('Active', 'چالو')]}>
          {data?.types.map((t) => (
            <tr key={t.id}>
              <td className={td}>{t.name}</td>
              <td className={td}>{t.commission_type === 'fixed' ? rupees(t.default_fixed) : `${t.default_rate}%`}</td>
              <td className={td}>{t.businesses}</td>
              <td className={td}>{t.is_active ? <Pill tone="ok">{tx('on', 'آن')}</Pill> : <Pill>{tx('off', 'آف')}</Pill>}</td>
            </tr>
          ))}
        </Table>
      </Panel>

      <Panel title={tx('All rules (including old)', 'سب اصول (پرانے بھی)')}>
        {!data ? <p className="text-black/50">{tx('Loading…', 'لوڈ ہو رہا ہے…')}</p> : data.plans.length === 0 ? <p className="text-black/50">{tx('No rules yet. The default applies.', 'ابھی کوئی اصول نہیں۔ ڈیفالٹ لگ رہا ہے۔')}</p> : (
          <Table head={[tx('Applies to', 'کس پر'), tx('Commission', 'کمیشن'), tx('Limit', 'حد'), tx('From / to', 'کب سے / تک'), tx('Status', 'حالت'), tx('By whom', 'کس نے'), '']}>
            {data.plans.map((p) => (
              <tr key={p.id}>
                <td className={td}>{p.scope === 'all' ? <b>{tx('All businesses', 'سب کاروبار')}</b> : p.scope === 'store' ? <><b>{p.store_name}</b><br /><span className="text-sm text-black/50">{p.type_name}</span></> : <b>{p.type_name} {tx('(all)', '(سب)')}</b>}</td>
                <td className={td}>{p.commission_type === 'fixed' ? rupees(p.fixed_amount) : `${p.rate}%`}</td>
                <td className={`${td} text-sm`}>{p.min_amount != null ? tx(`min ${rupees(p.min_amount)}`, `کم از کم ${rupees(p.min_amount)}`) : ''}{p.max_amount != null ? tx(`· max ${rupees(p.max_amount)}`, `· زیادہ سے زیادہ ${rupees(p.max_amount)}`) : ''}</td>
                <td className={`${td} text-sm`}>{pkTime(p.valid_from)} → {p.valid_to ? pkTime(p.valid_to) : tx('until turned off', 'جب تک بند نہ ہو')}</td>
                <td className={td}><Pill tone={STATE_TONE[p.state] ?? 'mut'}>{STATE_LABEL[p.state] ?? p.state}</Pill></td>
                <td className={`${td} text-sm`}>{p.created_by_name ?? '—'}{p.note ? <><br /><span className="text-black/50">{p.note}</span></> : null}</td>
                <td className={td}>
                  {canEdit && (p.state === 'active' || p.state === 'upcoming') && (
                    <span className="flex gap-2 text-sm">
                      <button className="underline" onClick={() => end(p, 'end_now')}>{tx('End now', 'ابھی ختم')}</button>
                      <button className="text-red-700 underline" onClick={() => end(p, 'switch_off')}>{tx('Closed', 'بند')}</button>
                    </span>
                  )}
                </td>
              </tr>
            ))}
          </Table>
        )}
      </Panel>

      <Panel title={tx('Commission income', 'کمیشن کی آمدنی')}
        right={<div className="flex flex-wrap items-center gap-2">
          <input type="date" className="h-10 rounded-lg border border-line px-2" value={period.from} onChange={(e) => setPeriod({ ...period, from: e.target.value })} aria-label={tx('From', 'کب سے')} />
          <input type="date" className="h-10 rounded-lg border border-line px-2" value={period.to} onChange={(e) => setPeriod({ ...period, to: e.target.value })} aria-label={tx('To', 'کب تک')} />
          <button className={btn} onClick={() => office.commissionReport(period).then(setReport).catch((e) => setErr((e as Error).message))}>{tx('Show', 'دکھائیں')}</button>
          {hasPerm('export.run') && <button className={btn} onClick={() => downloadSheet(office.commissionReportPath(period), 'commission').catch((e) => setErr((e as Error).message))}>{tx('Excel sheet', 'ایکسل شیٹ')}</button>}
        </div>}>
        {report ? (
          <>
            <p className="mb-2 text-lg">{tx('Total commission:', 'کل کمیشن:')} <b>{rupees(report.total)}</b></p>
            <Table head={[tx('Type', 'قسم'), tx('Orders', 'آرڈرز'), tx('Service jobs', 'سروس کام'), tx('Bill', 'بل'), tx('Commission', 'کمیشن')]}>
              {report.byType.map((x: Row) => (
                <tr key={x.business_type}><td className={td}>{x.business_type}</td><td className={td}>{x.orders}</td><td className={td}>{x.service_jobs}</td>
                  <td className={td}>{rupees(x.bills)}</td><td className={td}>{rupees(x.commission)}</td></tr>
              ))}
            </Table>
          </>
        ) : <p className="text-black/50">{tx('Pick dates and press "Show".', 'تاریخیں چن کر "دکھائیں" دبائیں۔')}</p>}
      </Panel>

      <TermsPanel canEdit={hasPerm('settings.manage')} />
    </div>
  );
}
