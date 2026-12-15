'use client';
import { useEffect, useState } from 'react';
import { hasPerm } from '@/lib/api';
import { adminApi, type StaffRow } from '@/lib/admin';
import { Panel, Pill, Table, td } from './ui';

export const ROLE_LABEL: Record<string, string> = {
  super_admin: 'Owner (super admin)', admin: 'Admin', ops: 'Office staff', support: 'Call center',
  accounts: 'Accounts (hisaab)', logistics: 'Logistics (riders)', marketing: 'Marketing',
};
/** Roles the owner can give, in the order shown in the form. */
const ASSIGNABLE = ['support', 'ops', 'logistics', 'accounts', 'marketing', 'admin'];
const MATRIX_ROLES = ['super_admin', 'admin', 'ops', 'support', 'accounts', 'logistics', 'marketing'];

/** What each permission means, in the owner's words. Keys come from apps/api/src/common/auth/permissions.ts. */
const PERM_LABEL: [string, string][] = [
  ['dashboard.view', 'Aaj ka haal (dashboard)'],
  ['orders.view', 'Orders dekhna, order ki poori kahani'],
  ['orders.act', 'Order par note, escalate, cancel'],
  ['rx.view', 'Nuskhay dekhna'],
  ['people.view', 'Customers / riders / karobar dekhna'],
  ['people.edit', 'Log aur karobar register / edit karna'],
  ['kyc.decide', 'Karobar / rider approve ya reject'],
  ['users.block', 'Kisi ka login band / chalu'],
  ['settings.manage', 'Karobar ki qismein on/off, minimum order'],
  ['zones.manage', 'Zones aur delivery fee'],
  ['finance.view', 'Payouts, rider cash, paisay ka hisaab dekhna'],
  ['finance.act', 'Payout banana / paid, cash jama verify, wasooli'],
  ['commission.manage', 'Commission form (naya rule, rule khatam)'],
  ['ledger.view', 'Rider aur karobar ke ledger'],
  ['tickets.view', 'Shikayatein dekhna'],
  ['tickets.act', 'Shikayat darj karna, jawab, band karna'],
  ['export.run', 'Excel sheet nikalna'],
  ['integrations.manage', 'Email / Facebook darwazay'],
  ['bank.view', 'Poora bank account number dekhna'],
  ['audit.view', 'Audit log'],
  ['staff.manage', 'Staff banana, role, ek dafa ka password'],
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
      <h1 className="text-3xl font-extrabold tracking-tight">Staff</h1>
      {err && <p role="alert" className="rounded-xl bg-red-50 p-3 text-red-700">{err}</p>}
      {msg && <p className="rounded-xl bg-okbg p-3 text-ok">{msg}</p>}
      {otp && (
        <div role="status" className="rounded-xl border-2 border-plum bg-white p-4">
          <p className="font-semibold">{otp.name} ka ek dafa ka password (sirf abhi dikh raha hai):</p>
          <p className="my-2 select-all font-mono text-2xl tracking-wider">{otp.password}</p>
          <p className="text-sm text-black/60">Yeh password usay khud batayein (WhatsApp ya kagaz par na chhorein). Pehli login par woh apna password banayega aur authenticator lagayega.</p>
          <button className="mt-2 underline" onClick={() => setOtp(null)}>Chhupa dein</button>
        </div>
      )}

      <Panel title="Naya staff member">
        <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); act(adminApi.addStaff(f), 'Staff ban gaya. Ab list mein us ke saamne "Ek dafa ka password" dabayein aur woh password usay khud batayein.'); }}>
          <label className="text-sm font-semibold">Naam<input aria-label="Staff naam" value={f.fullName} onChange={(e) => setF({ ...f, fullName: e.target.value })} className="mt-1 block h-11 rounded-xl border border-line px-3 text-base font-normal" /></label>
          <label className="text-sm font-semibold">Mobile<input aria-label="Staff mobile" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} inputMode="tel" className="mt-1 block h-11 rounded-xl border border-line px-3 text-base font-normal" /></label>
          <label className="text-sm font-semibold">Role
            <select aria-label="Staff role" value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })} className="mt-1 block h-11 rounded-xl border border-line px-3 text-base font-normal">
              {ASSIGNABLE.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
            </select>
          </label>
          <button className="h-11 rounded-xl bg-brand px-5 font-bold text-white">Banayein</button>
        </form>
      </Panel>

      <Panel title="Staff list">
        {!rows ? <p className="text-black/50">Load ho raha hai…</p> : (
          <Table head={['Naam', 'Mobile', 'Role', 'Password', 'Authenticator', 'Aakhri login', '']}>
            {rows.map((r) => (
              <tr key={r.id}>
                <td className={`${td} font-semibold`}>{r.full_name ?? '—'} {!r.is_active && <Pill tone="bad">band</Pill>} {r.locked && <Pill tone="warn">ruka hua</Pill>}</td>
                <td className={`${td} whitespace-nowrap`}>{r.phone}</td>
                <td className={td}>
                  {r.role === 'super_admin' ? ROLE_LABEL[r.role] : (
                    <select aria-label={`Role ${r.full_name}`} value={r.role} onChange={(e) => act(adminApi.editStaff(r.id, { role: e.target.value }), 'Role badal gaya. Us ka purana login khatam.')} className="h-9 rounded-lg border border-line px-2">
                      {ASSIGNABLE.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
                    </select>
                  )}
                </td>
                <td className={td}>{r.has_password ? <Pill tone="ok">hai</Pill> : <Pill tone="warn">setup baqi</Pill>}</td>
                <td className={td}>{r.has_2fa ? <Pill tone="ok">laga hai</Pill> : <Pill tone="warn">nahi</Pill>}</td>
                <td className={`${td} whitespace-nowrap text-sm`}>{r.last_login_at ? `${new Date(r.last_login_at).toLocaleString('en-PK')} · ${r.last_login_ip ?? ''}` : '—'}</td>
                <td className={`${td} whitespace-nowrap`}>
                  {r.role !== 'super_admin' && (
                    <span className="flex gap-2 text-sm">
                      <button className="underline" onClick={() => act(adminApi.editStaff(r.id, { isActive: !r.is_active }), r.is_active ? 'Login band kar diya.' : 'Login chalu.')}>{r.is_active ? 'Band karein' : 'Chalu karein'}</button>
                      <button className="font-semibold text-plum underline" onClick={() => {
                        if (!window.confirm(`${r.full_name ?? r.phone} ka naya ek dafa ka password banayein? Purana password aur authenticator khatam ho jayenge.`)) return;
                        setErr(null); setMsg(null);
                        adminApi.oneTimePassword(r.id).then((x) => { setOtp({ name: r.full_name ?? r.phone, password: x.oneTimePassword }); load(); }).catch((e) => setErr((e as Error).message));
                      }}>Ek dafa ka password</button>
                      <button className="underline" onClick={() => act(adminApi.resetStaff(r.id), 'Password aur authenticator saaf. Woh "Pehli dafa login" dobara kare.')}>Reset</button>
                      <button className="text-red-700 underline" onClick={() => act(adminApi.editStaff(r.id, { remove: true }), 'Staff se hata diya.')}>Hatayein</button>
                    </span>
                  )}
                </td>
              </tr>
            ))}
          </Table>
        )}
      </Panel>

      <Panel title="Kaun kya kar sakta hai">
        <Table head={['Kaam', ...MATRIX_ROLES.map((r) => ROLE_LABEL[r])]}>
          {PERM_LABEL.map(([k, label]) => (
            <tr key={k}><td className={td}>{label}</td>{MATRIX_ROLES.map((r) => (
              <td key={r} className={`${td} text-center`}>{r === 'super_admin' || matrix?.[r]?.includes(k) ? '✅' : '—'}</td>))}</tr>
          ))}
        </Table>
        {!matrix && <p className="mt-2 text-sm text-black/50">Server se list aa rahi hai…</p>}
        <p className="mt-2 text-sm text-black/60">Har staff login: mobile + password + authenticator app ka code. 30 minute kuch na karein to login khatam, 12 ghante baad dobara login. 5 ghalat koshishon par login 15 minute ruk jata hai.</p>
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
      <h1 className="text-3xl font-extrabold tracking-tight">Mera account</h1>
      {!hasPerm('staff.manage') && <p className="text-black/60">Password bhool jayein ya phone gum ho jaye to owner se &quot;Reset&quot; karwayein.</p>}
      <Panel title="Password badlein">
        <form className="space-y-3" onSubmit={(e) => {
          e.preventDefault(); setErr(null); setMsg(null);
          if (n !== n2) { setErr('Dono naye password aik jaise nahi.'); return; }
          adminApi.changePassword(o, n).then(() => { setMsg('Password badal gaya. Doosre computers par login khatam.'); setO(''); setN(''); setN2(''); }).catch((x) => setErr((x as Error).message));
        }}>
          <input type="password" aria-label="Purana password" placeholder="Purana password" value={o} onChange={(e) => setO(e.target.value)} className="h-11 w-full rounded-xl border border-line px-3" />
          <input type="password" aria-label="Naya password" placeholder="Naya password (10+ harf)" value={n} onChange={(e) => setN(e.target.value)} className="h-11 w-full rounded-xl border border-line px-3" />
          <input type="password" aria-label="Naya password dobara" placeholder="Naya password dobara" value={n2} onChange={(e) => setN2(e.target.value)} className="h-11 w-full rounded-xl border border-line px-3" />
          <button className="h-11 w-full rounded-xl bg-brand font-bold text-white">Badlein</button>
        </form>
        {err && <p role="alert" className="mt-3 rounded-lg bg-red-50 p-2 text-sm text-red-700">{err}</p>}
        {msg && <p className="mt-3 rounded-lg bg-okbg p-2 text-sm text-ok">{msg}</p>}
      </Panel>
    </div>
  );
}
