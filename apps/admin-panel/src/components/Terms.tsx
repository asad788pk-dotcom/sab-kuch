'use client';
import { Fragment, useEffect, useState } from 'react';
import { office, pkTime, type Row } from '@/lib/office';
import { btn, btnMain, Field, inputCls, Panel, Table, td } from './ui';
import { tx } from '@/lib/lang';

/**
 * Terms every business accepts at sign-up (launch offer, when commission starts). A published version is never
 * edited: "Publish new version" adds one, and every business sees it in its panel and is asked to accept again.
 */
export function TermsPanel({ canEdit }: { canEdit: boolean }) {
  const [data, setData] = useState<Row | null>(null);
  const [edit, setEdit] = useState<{ title: string; bodyUr: string; bodyEn: string; note: string } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [show, setShow] = useState<number | null>(null);
  const load = () => office.terms().then(setData).catch((e) => setErr((e as Error).message));
  useEffect(() => { void load(); }, []);
  const cur: Row | undefined = data?.versions?.[0];

  const startEdit = () => {
    setMsg(null); setErr(null);
    setEdit({ title: cur?.title ?? 'SAB KUCH کاروباری شرائط', bodyUr: cur?.body_ur ?? '', bodyEn: cur?.body_en ?? '', note: '' });
  };
  const publish = () => {
    if (!edit) return;
    if (!window.confirm(tx('Publish these as the new terms? Every business will be asked to accept them again.', 'یہ نئی شرائط شائع کریں؟ ہر کاروبار سے دوبارہ منظوری مانگی جائے گی۔'))) return;
    setErr(null);
    office.publishTerms({ title: edit.title, bodyUr: edit.bodyUr, bodyEn: edit.bodyEn, note: edit.note || undefined })
      .then((r) => { setMsg(tx(`Version ${r.version} published.`, `ورژن ${r.version} شائع ہو گیا۔`)); setEdit(null); void load(); })
      .catch((e) => setErr((e as Error).message));
  };

  return (
    <Panel title={tx('Terms for businesses', 'کاروباروں کی شرائط')}
      right={canEdit && !edit ? <button className={btn} onClick={startEdit}>{tx('Change terms', 'شرائط بدلیں')}</button> : undefined}>
      <p className="mb-3 max-w-3xl text-sm text-black/55">
        {tx('Every business ticks these at sign-up. A business the office adds is asked to accept them in its own panel. The record keeps which version each owner accepted and when.',
          'ہر کاروبار رجسٹریشن پر یہ شرائط منظور کرتا ہے۔ دفتر سے ڈالا گیا کاروبار اپنے پینل میں منظور کرتا ہے۔ ریکارڈ میں رہتا ہے کہ کس مالک نے کون سا ورژن کب منظور کیا۔')}
      </p>
      {err && <p role="alert" className="mb-3 rounded-xl bg-red-50 p-3 text-red-700">{err}</p>}
      {msg && <p className="mb-3 rounded-xl bg-okbg p-3 text-ok">{msg}</p>}
      {data && (
        <p className="mb-3 font-semibold">{tx(`${data.on_current} of ${data.businesses} businesses have accepted the current version.`, `${data.businesses} میں سے ${data.on_current} کاروباروں نے موجودہ ورژن منظور کیا ہے۔`)}</p>
      )}
      {edit ? (
        <div className="space-y-3">
          <Field label={tx('Title', 'عنوان')}><input className={inputCls} value={edit.title} onChange={(e) => setEdit({ ...edit, title: e.target.value })} aria-label={tx('Title', 'عنوان')} /></Field>
          <Field label={tx('Terms in Urdu (one point per line)', 'اردو میں شرائط (ہر نکتہ نئی لائن پر)')}>
            <textarea dir="rtl" className="min-h-64 w-full rounded-xl border border-line p-3 leading-7" value={edit.bodyUr} onChange={(e) => setEdit({ ...edit, bodyUr: e.target.value })} aria-label={tx('Terms in Urdu', 'اردو شرائط')} />
          </Field>
          <Field label={tx('Terms in English', 'انگریزی میں شرائط')}>
            <textarea className="min-h-48 w-full rounded-xl border border-line p-3" value={edit.bodyEn} onChange={(e) => setEdit({ ...edit, bodyEn: e.target.value })} aria-label={tx('Terms in English', 'انگریزی شرائط')} />
          </Field>
          <Field label={tx('Note (what changed)', 'نوٹ (کیا بدلا)')}><input className={inputCls} value={edit.note} onChange={(e) => setEdit({ ...edit, note: e.target.value })} aria-label={tx('Note', 'نوٹ')} /></Field>
          <div className="flex gap-2">
            <button className={btnMain} onClick={publish}>{tx('Publish new version', 'نیا ورژن شائع کریں')}</button>
            <button className={btn} onClick={() => setEdit(null)}>{tx('Cancel', 'رہنے دیں')}</button>
          </div>
        </div>
      ) : (
        <Table head={[tx('Version', 'ورژن'), tx('Published', 'کب'), tx('Accepted by', 'منظور کرنے والے'), '']}>
          {(data?.versions ?? []).map((v: Row) => (
            <Fragment key={v.version}>
              <tr>
                <td className={td}><b>v{v.version}</b> {v.title}{v.note && <div className="text-sm text-black/55">{v.note}</div>}</td>
                <td className={td}>{pkTime(v.created_at)}{v.created_by_name && <div className="text-sm text-black/55">{v.created_by_name}</div>}</td>
                <td className={td}>{tx(`${v.accepted} businesses`, `${v.accepted} کاروبار`)}</td>
                <td className={td}><button className="rounded-lg border border-line px-2 py-1 text-sm font-semibold" onClick={() => setShow(show === v.version ? null : v.version)}>{show === v.version ? tx('Hide', 'چھپائیں') : tx('Read', 'پڑھیں')}</button></td>
              </tr>
              {show === v.version && (
                <tr><td className={td} colSpan={4}>
                  <div dir="rtl" className="whitespace-pre-line leading-7">{v.body_ur}</div>
                  <div className="mt-3 whitespace-pre-line text-sm text-black/60">{v.body_en}</div>
                </td></tr>
              )}
            </Fragment>
          ))}
        </Table>
      )}
    </Panel>
  );
}
