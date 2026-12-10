'use client';
import { useEffect, useState } from 'react';
import { hasPerm } from '@/lib/api';
import { adminApi, type StaffRow } from '@/lib/admin';
import { Panel, Pill, Table, td } from './ui';

export const ROLE_LABEL: Record<string, string> = {
  super_admin: 'Owner (super admin)', admin: 'Admin', ops: 'Office staff', support: 'Call center',
};

/** The permission table, in the same words the owner sees in the guide. Must match apps/api/src/common/auth/permissions.ts. */
const MATRIX: [string, boolean, boolean, boolean, boolean][] = [
  // kaam                                                        owner  admin  office  call center
  ['Aaj ka haal (dashboard)', true, true, true, true],
  ['Orders dekhna, note likhna, admin ko escalate karna', true, true, true, true],
  ['Order cancel (rider ke uthane se pehle)', true, true, true, true],
  ['Order cancel (rider ke uthane ke baad)', true, true, false, false],
  ['Nuskhay dekhna', true, true, true, true],
  ['Customers / riders / dukaanein dekhna (call center ko number chhupe hue)', true, true, true, true],
  ['Shanakhti card / license ki tasveerein dekhna', true, true, true, false],
  ['Naye log aur dukaanein register / edit karna', true, true, true, false],
  ['Dukaan / rider approve ya reject karna', true, true, false, false],
  ['Kisi ka login band / chalu karna', true, true, false, false],
  ['Khaanay on/off, commission, minimum order', true, true, false, false],
  ['Zones aur delivery fee', true, true, false, false],
  ['Payouts aur rider cash dekhna', true, true, true, false],
  ['Payouts banana / approve / paid, cash jama verify, rider cash limit', true, true, false, false],
  ['Audit log', true, true, false, false],
  ['Staff banana, role badalna, password/authenticator reset', true, false, false, false],
];

export function Staff() {
  const [rows, setRows] = useState<StaffRow[] | null>(null);
  const [f, setF] = useState({ phone: '', fullName: '', role: 'support' });
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const load = () => adminApi.staff().then((r) => setRows(r.staff)).catch((e) => setErr((e as Error).message));
  useEffect(() => { load(); }, []);

  const act = (p: Promise<unknown>, ok: string) => { setErr(null); setMsg(null); p.then(() => { setMsg(ok); load(); }).catch((e) => setErr((e as Error).message)); };

  return (
    <div className="space-y-4">
      <h1 className="text-3xl font-extrabold tracking-tight">Staff</h1>
      {err && <p role="alert" className="rounded-xl bg-red-50 p-3 text-red-700">{err}</p>}
      {msg && <p className="rounded-xl bg-okbg p-3 text-ok">{msg}</p>}

      <Panel title="Naya staff member">
        <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); act(adminApi.addStaff(f), 'Staff ban gaya. Ab woh admin panel par "Pehli dafa login" se password aur authenticator lagaye.'); }}>
          <label className="text-sm font-semibold">Naam<input aria-label="Staff naam" value={f.fullName} onChange={(e) => setF({ ...f, fullName: e.target.value })} className="mt-1 block h-11 rounded-xl border border-line px-3 text-base font-normal" /></label>
          <label className="text-sm font-semibold">Mobile<input aria-label="Staff mobile" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} inputMode="tel" className="mt-1 block h-11 rounded-xl border border-line px-3 text-base font-normal" /></label>
          <label className="text-sm font-semibold">Role
            <select aria-label="Staff role" value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })} className="mt-1 block h-11 rounded-xl border border-line px-3 text-base font-normal">
              <option value="support">Call center</option><option value="ops">Office staff</option><option value="admin">Admin</option>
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
                      <option value="support">Call center</option><option value="ops">Office staff</option><option value="admin">Admin</option>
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
        <Table head={['Kaam', 'Owner', 'Admin', 'Office staff', 'Call center']}>
          {MATRIX.map(([k, ...v]) => (
            <tr key={k}><td className={td}>{k}</td>{v.map((x, i) => <td key={i} className={`${td} text-center`}>{x ? '✅' : '—'}</td>)}</tr>
          ))}
        </Table>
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
