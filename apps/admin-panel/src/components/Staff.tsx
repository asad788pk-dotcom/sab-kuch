'use client';
import { useEffect, useState } from 'react';
import { hasPerm } from '@/lib/api';
import { adminApi, type StaffRow } from '@/lib/admin';
import { Panel, Pill, Table, td } from './ui';
import { tx } from '@/lib/lang';

export const ROLE_LABEL: Record<string, string> = {
  super_admin: tx('Owner (super admin)', 'مالک (سپر ایڈمن)'), admin: tx('Admin', 'ایڈمن'), ops: tx('Office staff', 'دفتری اسٹاف'), support: tx('Call center', 'کال سینٹر'),
  accounts: tx('Accounts', 'اکاؤنٹس (حساب)'), logistics: tx('Logistics (riders)', 'لاجسٹکس (رائیڈرز)'), marketing: tx('Marketing', 'مارکیٹنگ'),
};
/** Roles the owner can give, in the order shown in the form. */
const ASSIGNABLE = ['support', 'ops', 'logistics', 'accounts', 'marketing', 'admin'];
const MATRIX_ROLES = ['super_admin', 'admin', 'ops', 'support', 'accounts', 'logistics', 'marketing'];

/** What each permission means, in the owner's words. Keys come from apps/api/src/common/auth/permissions.ts. */
const PERM_LABEL: [string, string][] = [
  ['dashboard.view', tx('Today (dashboard)', 'آج کا حال (ڈیش بورڈ)')],
  ['orders.view', tx('View orders and full order history', 'آرڈرز دیکھنا، آرڈر کی پوری کہانی')],
  ['orders.act', tx('Order notes, escalate, cancel', 'آرڈر پر نوٹ، اسکیلیٹ، منسوخ')],
  ['rx.view', tx('View prescriptions', 'نسخے دیکھنا')],
  ['people.view', tx('View customers / riders / businesses', 'کسٹمرز / رائیڈرز / کاروبار دیکھنا')],
  ['people.edit', tx('Register / edit people and businesses', 'لوگ اور کاروبار رجسٹر / ایڈٹ کرنا')],
  ['kyc.decide', tx('Approve or reject businesses / riders', 'کاروبار / رائیڈر منظور یا مسترد')],
  ['users.block', tx('Turn anyone\'s login off / on', 'کسی کا لاگ ان بند / چالو')],
  ['settings.manage', tx('Business types on/off, minimum order', 'کاروبار کی قسمیں آن/آف، کم از کم آرڈر')],
  ['zones.manage', tx('Zones and delivery fees', 'زونز اور ڈیلیوری فیس')],
  ['finance.view', tx('View payouts, rider cash, money accounts', 'ادائیگیاں، رائیڈر کیش، پیسوں کا حساب دیکھنا')],
  ['finance.act', tx('Create / mark payouts paid, verify cash deposits, collections', 'ادائیگی بنانا / ادا شدہ، کیش جمع کی تصدیق، وصولی')],
  ['commission.manage', tx('Commission form (new rule, end rule)', 'کمیشن فارم (نیا اصول، اصول ختم)')],
  ['ledger.view', tx('Rider and business ledgers', 'رائیڈر اور کاروبار کے لیجر')],
  ['tickets.view', tx('View complaints', 'شکایات دیکھنا')],
  ['tickets.act', tx('Log, answer and close complaints', 'شکایت درج کرنا، جواب، بند کرنا')],
  ['export.run', tx('Download Excel sheets', 'ایکسل شیٹ نکالنا')],
  ['integrations.manage', tx('Email / Facebook links', 'ای میل / فیس بک رابطے')],
  ['bank.view', tx('See full bank account numbers', 'پورا بینک اکاؤنٹ نمبر دیکھنا')],
  ['audit.view', tx('Audit log', 'آڈٹ لاگ')],
  ['staff.manage', tx('Create staff, roles, one-time passwords', 'اسٹاف بنانا، رول، ایک دفعہ کا پاس ورڈ')],
];

export function Staff() {
  const [rows, setRows] = useState<StaffRow[] | null>(null);
  const [matrix, setMatrix] = useState<Record<string, string[]> | null>(null);
  const [otp, setOtp] = useState<{ name: string; password: string } | null>(null);
  const [f, setF] = useState({ phone: '', fullName: '', role: 'support' });
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const load = () => adminApi.staff().then((r) => { setRows(r.staff); if (r.matrix) setMatrix(r.matrix); }).catch((e) => setErr((e as Error).message));
  useEffect(() => { load(); }, []);

  const act = (p: Promise<unknown>, ok: string) => { setErr(null); setMsg(null); p.then(() => { setMsg(ok); load(); }).catch((e) => setErr((e as Error).message)); };

  return (
    <div className="space-y-4">
      <h1 className="text-3xl font-extrabold tracking-tight">{tx('Staff', 'اسٹاف')}</h1>
      {err && <p role="alert" className="rounded-xl bg-red-50 p-3 text-red-700">{err}</p>}
      {msg && <p className="rounded-xl bg-okbg p-3 text-ok">{msg}</p>}
      {otp && (
        <div role="status" className="rounded-xl border-2 border-plum bg-white p-4">
          <p className="font-semibold">{otp.name} {tx(': one-time password (shown only now):', 'کا ایک دفعہ کا پاس ورڈ (صرف ابھی دکھ رہا ہے):')}</p>
          <p className="my-2 select-all font-mono text-2xl tracking-wider">{otp.password}</p>
          <p className="text-sm text-black/60">{tx('Tell them this password yourself (don\'t leave it on WhatsApp or paper). At first login they will set their own password and add an authenticator.', 'یہ پاس ورڈ اسے خود بتائیں (واٹس ایپ یا کاغذ پر نہ چھوڑیں)۔ پہلی لاگ ان پر وہ اپنا پاس ورڈ بنائے گا اور آتھنٹیکیٹر لگائے گا۔')}</p>
          <button className="mt-2 underline" onClick={() => setOtp(null)}>{tx('Hide', 'چھپا دیں')}</button>
        </div>
      )}

      <Panel title={tx('New staff member', 'نیا اسٹاف ممبر')}>
        <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); act(adminApi.addStaff(f), tx('Staff member created. Now press "One-time password" next to them in the list and tell them that password yourself.', 'اسٹاف بن گیا۔ اب لسٹ میں اس کے سامنے "ایک دفعہ کا پاس ورڈ" دبائیں اور وہ پاس ورڈ اسے خود بتائیں۔')); }}>
          <label className="text-sm font-semibold">{tx('Name', 'نام')}<input aria-label={tx('Staff name', 'اسٹاف کا نام')} value={f.fullName} onChange={(e) => setF({ ...f, fullName: e.target.value })} className="mt-1 block h-11 rounded-xl border border-line px-3 text-base font-normal" /></label>
          <label className="text-sm font-semibold">{tx('Mobile', 'موبائل')}<input aria-label={tx('Staff mobile', 'اسٹاف موبائل')} value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} inputMode="tel" className="mt-1 block h-11 rounded-xl border border-line px-3 text-base font-normal" /></label>
          <label className="text-sm font-semibold">{tx('Role', 'رول')}
            <select aria-label={tx('Staff role', 'اسٹاف رول')} value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })} className="mt-1 block h-11 rounded-xl border border-line px-3 text-base font-normal">
              {ASSIGNABLE.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
            </select>
          </label>
          <button className="h-11 rounded-xl bg-brand px-5 font-bold text-white">{tx('Create', 'بنائیں')}</button>
        </form>
      </Panel>

      <Panel title={tx('Staff list', 'اسٹاف لسٹ')}>
        {!rows ? <p className="text-black/50">{tx('Loading…', 'لوڈ ہو رہا ہے…')}</p> : (
          <Table head={[tx('Name', 'نام'), tx('Mobile', 'موبائل'), tx('Role', 'رول'), tx('Password', 'پاس ورڈ'), tx('Authenticator', 'آتھنٹیکیٹر'), tx('Last login', 'آخری لاگ ان'), '']}>
            {rows.map((r) => (
              <tr key={r.id}>
                <td className={`${td} font-semibold`}>{r.full_name ?? '—'} {!r.is_active && <Pill tone="bad">{tx('off', 'بند')}</Pill>} {r.locked && <Pill tone="warn">{tx('locked', 'رکا ہوا')}</Pill>}</td>
                <td className={`${td} whitespace-nowrap`}>{r.phone}</td>
                <td className={td}>
                  {r.role === 'super_admin' ? ROLE_LABEL[r.role] : (
                    <select aria-label={tx(`Role ${r.full_name}`, `رول ${r.full_name}`)} value={r.role} onChange={(e) => act(adminApi.editStaff(r.id, { role: e.target.value }), tx('Role changed. Their old login has ended.', 'رول بدل گیا۔ اس کا پرانا لاگ ان ختم۔'))} className="h-9 rounded-lg border border-line px-2">
                      {ASSIGNABLE.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
                    </select>
                  )}
                </td>
                <td className={td}>{r.has_password ? <Pill tone="ok">{tx('set', 'ہے')}</Pill> : <Pill tone="warn">{tx('setup pending', 'سیٹ اپ باقی')}</Pill>}</td>
                <td className={td}>{r.has_2fa ? <Pill tone="ok">{tx('added', 'لگا ہے')}</Pill> : <Pill tone="warn">{tx('no', 'نہیں')}</Pill>}</td>
                <td className={`${td} whitespace-nowrap text-sm`}>{r.last_login_at ? `${new Date(r.last_login_at).toLocaleString('en-PK')} · ${r.last_login_ip ?? ''}` : '—'}</td>
                <td className={`${td} whitespace-nowrap`}>
                  {r.role !== 'super_admin' && (
                    <span className="flex gap-2 text-sm">
                      <button className="underline" onClick={() => act(adminApi.editStaff(r.id, { isActive: !r.is_active }), r.is_active ? tx('Login turned off.', 'لاگ ان بند کر دیا۔') : tx('Login turned on.', 'لاگ ان چالو۔'))}>{r.is_active ? tx('Close', 'بند کریں') : tx('Turn on', 'چالو کریں')}</button>
                      <button className="font-semibold text-plum underline" onClick={() => {
                        if (!window.confirm(tx(`Make a new one-time password for ${r.full_name ?? r.phone}? The old password and authenticator will be removed.`, `${r.full_name ?? r.phone} کا نیا ایک دفعہ کا پاس ورڈ بنائیں؟ پرانا پاس ورڈ اور آتھنٹیکیٹر ختم ہو جائیں گے۔`))) return;
                        setErr(null); setMsg(null);
                        adminApi.oneTimePassword(r.id).then((x) => { setOtp({ name: r.full_name ?? r.phone, password: x.oneTimePassword }); load(); }).catch((e) => setErr((e as Error).message));
                      }}>{tx('One-time password', 'ایک دفعہ کا پاس ورڈ')}</button>
                      <button className="underline" onClick={() => act(adminApi.resetStaff(r.id), tx('Password and authenticator cleared. They should do "First login" again.', 'پاس ورڈ اور آتھنٹیکیٹر صاف۔ وہ "پہلی دفعہ لاگ ان" دوبارہ کرے۔'))}>{tx('Reset', 'ری سیٹ')}</button>
                      <button className="text-red-700 underline" onClick={() => act(adminApi.editStaff(r.id, { remove: true }), tx('Removed from staff.', 'اسٹاف سے ہٹا دیا۔'))}>{tx('Remove', 'ہٹائیں')}</button>
                    </span>
                  )}
                </td>
              </tr>
            ))}
          </Table>
        )}
      </Panel>

      <Panel title={tx('Who can do what', 'کون کیا کر سکتا ہے')}>
        <Table head={[tx('Task', 'کام'), ...MATRIX_ROLES.map((r) => ROLE_LABEL[r])]}>
          {PERM_LABEL.map(([k, label]) => (
            <tr key={k}><td className={td}>{label}</td>{MATRIX_ROLES.map((r) => (
              <td key={r} className={`${td} text-center`}>{r === 'super_admin' || matrix?.[r]?.includes(k) ? '✅' : '—'}</td>))}</tr>
          ))}
        </Table>
        {!matrix && <p className="mt-2 text-sm text-black/50">{tx('Loading the list from the server…', 'سرور سے لسٹ آ رہی ہے…')}</p>}
        <p className="mt-2 text-sm text-black/60">{tx('Every staff login: mobile + password + authenticator app code. Login ends after 30 minutes of no activity, and again after 12 hours. After 5 wrong tries, login is locked for 15 minutes.', 'ہر اسٹاف لاگ ان: موبائل + پاس ورڈ + آتھنٹیکیٹر ایپ کا کوڈ۔ 30 منٹ کچھ نہ کریں تو لاگ ان ختم، 12 گھنٹے بعد دوبارہ لاگ ان۔ 5 غلط کوششوں پر لاگ ان 15 منٹ رک جاتا ہے۔')}</p>
      </Panel>
    </div>
  );
}

/** Every staff member: change own password. */
export function MyAccount() {
  const [o, setO] = useState(''); const [n, setN] = useState(''); const [n2, setN2] = useState('');
  const [msg, setMsg] = useState<string | null>(null); const [err, setErr] = useState<string | null>(null);
  return (
    <div className="max-w-md space-y-4">
      <h1 className="text-3xl font-extrabold tracking-tight">{tx('My account', 'میرا اکاؤنٹ')}</h1>
      {!hasPerm('staff.manage') && <p className="text-black/60">{tx('If you forget your password or lose your phone, ask the owner to "Reset" it.', 'پاس ورڈ بھول جائیں یا فون گم ہو جائے تو مالک سے "ری سیٹ" کروائیں۔')}</p>}
      <Panel title={tx('Change password', 'پاس ورڈ بدلیں')}>
        <form className="space-y-3" onSubmit={(e) => {
          e.preventDefault(); setErr(null); setMsg(null);
          if (n !== n2) { setErr(tx('The two new passwords don\'t match.', 'دونوں نئے پاس ورڈ ایک جیسے نہیں۔')); return; }
          adminApi.changePassword(o, n).then(() => { setMsg(tx('Password changed. Logins on other computers have ended.', 'پاس ورڈ بدل گیا۔ دوسرے کمپیوٹرز پر لاگ ان ختم۔')); setO(''); setN(''); setN2(''); }).catch((x) => setErr((x as Error).message));
        }}>
          <input type="password" aria-label={tx('Old password', 'پرانا پاس ورڈ')} placeholder={tx('Old password', 'پرانا پاس ورڈ')} value={o} onChange={(e) => setO(e.target.value)} className="h-11 w-full rounded-xl border border-line px-3" />
          <input type="password" aria-label={tx('New password', 'نیا پاس ورڈ')} placeholder={tx('New password (10+ characters)', 'نیا پاس ورڈ (10+ حروف)')} value={n} onChange={(e) => setN(e.target.value)} className="h-11 w-full rounded-xl border border-line px-3" />
          <input type="password" aria-label={tx('New password again', 'نیا پاس ورڈ دوبارہ')} placeholder={tx('New password again', 'نیا پاس ورڈ دوبارہ')} value={n2} onChange={(e) => setN2(e.target.value)} className="h-11 w-full rounded-xl border border-line px-3" />
          <button className="h-11 w-full rounded-xl bg-brand font-bold text-white">{tx('Change', 'بدلیں')}</button>
        </form>
        {err && <p role="alert" className="mt-3 rounded-lg bg-red-50 p-2 text-sm text-red-700">{err}</p>}
        {msg && <p className="mt-3 rounded-lg bg-okbg p-2 text-sm text-ok">{msg}</p>}
      </Panel>
    </div>
  );
}
