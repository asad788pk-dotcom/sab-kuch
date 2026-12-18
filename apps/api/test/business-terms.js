// Business terms (Dec 18): every business accepts SAB KUCH's terms (launch offer 0% for 6 months, commission
// after that) at sign-up. The exact version and time are kept. A business the office adds, or any business after
// the admin publishes a new version, is asked to accept in its own panel; only the owner can accept.
// Needs the API running with DEV_OTP_INBOX=true and DEMO_DATA=true (local-test setup).
const { staffLogin } = require('./lib/staff');
const BASE = process.env.API_URL ?? 'http://localhost:4000', B = BASE + '/v1';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
const ok = (label, cond, extra = '') => { console.log(`${cond ? 'PASS' : 'FAIL'}  ${label}${extra ? '  ' + extra : ''}`); if (!cond) failures++; };
async function raw(method, path, token, body) {
  const isForm = body instanceof FormData;
  const r = await fetch(B + path, { method, headers: { ...(token ? { authorization: 'Bearer ' + token } : {}), ...(body && !isForm ? { 'content-type': 'application/json' } : {}) },
    body: body ? (isForm ? body : JSON.stringify(body)) : undefined });
  const t = await r.text(); let j; try { j = JSON.parse(t); } catch { j = t; }
  return { status: r.status, body: j };
}
async function call(method, path, token, body) {
  const r = await raw(method, path, token, body);
  if (r.status >= 400) throw new Error(`${method} ${path} -> ${r.status} ${JSON.stringify(r.body)}`);
  return r.body;
}
async function login(phone) {
  await sleep(1100);
  await call('POST', '/auth/otp/request', null, { phone });
  const want = '+92' + phone.slice(1);
  const code = (await call('GET', '/auth/dev/otp')).filter((x) => x.phone === want).pop()?.code ?? (process.env.TEST_LOGIN_CODE || '123456');
  return (await call('POST', '/auth/otp/verify', null, { phone, code })).accessToken;
}
const rand = () => String(Math.floor(1000000 + Math.random() * 8999999));
const cnic13 = () => '36302' + rand() + String(Math.floor(Math.random() * 10));
const form = (o) => { const fd = new FormData(); for (const [k, v] of Object.entries(o)) fd.append(k, String(v)); return fd; };
const fields = (extra = {}) => ({ typeSlug: 'home-services', businessName: `Terms Plumbing ${rand()}`, ownerName: 'Usman Ali', ownerCnic: cnic13(),
  address: 'Cantt, Multan', lat: '30.19', lng: '71.46', bankMethod: 'raast', accountTitle: 'Usman Ali', accountNumber: '0321' + rand(), ...extra });

(async () => {
  const admin = (await staffLogin(BASE, '03005555555')).accessToken;

  console.log('--- 1. The terms in force, for the sign-up form (no login needed)');
  const cur = await call('GET', '/terms/business');
  ok('terms are published', cur && cur.version >= 1 && cur.body_ur.length > 50 && cur.body_en.length > 50, cur && `v${cur.version}`);
  ok('they mention the 6-month launch offer', /6/.test(cur.body_ur) && /6 months/.test(cur.body_en));

  console.log('--- 2. Self sign-up with the tick records the version and time');
  const t1 = await login('0307' + rand());
  const a1 = await call('POST', '/register/business', t1, form(fields({ acceptTerms: 'true', termsVersion: cur.version })));
  const m1 = await call('GET', `/my/businesses/${a1.storeId}/terms`, a1.accessToken);
  ok('accepted version saved', m1.accepted?.version === cur.version && !!m1.accepted.at && m1.upToDate === true, JSON.stringify(m1.accepted));

  console.log('--- 3. A form showing an old version is turned back, and nothing is made');
  const t2 = await login('0307' + rand());
  const stale = await raw('POST', '/register/business', t2, form(fields({ acceptTerms: 'true', termsVersion: cur.version + 99 })));
  ok('old/unknown version refused (409)', stale.status === 409 && stale.body?.code === 'TERMS_CHANGED', JSON.stringify(stale.body));
  const again = await raw('POST', '/register/business', t2, form(fields({ acceptTerms: 'true', termsVersion: cur.version })));
  ok('same owner can then apply with the right version', again.status < 300, String(again.status));

  console.log('--- 4. Sign-up without the tick (older app): the panel asks afterwards');
  const t3 = await login('0307' + rand());
  const a3 = await call('POST', '/register/business', t3, form(fields()));
  const m3 = await call('GET', `/my/businesses/${a3.storeId}/terms`, a3.accessToken);
  ok('not accepted yet, owner can accept', m3.accepted === null && m3.upToDate === false && m3.canAccept === true);
  await call('POST', `/my/businesses/${a3.storeId}/terms/accept`, a3.accessToken, { version: cur.version });
  const m3b = await call('GET', `/my/businesses/${a3.storeId}/terms`, a3.accessToken);
  ok('accepted in the panel', m3b.upToDate === true && m3b.accepted?.version === cur.version);

  console.log('--- 5. A business the office adds: the admin cannot accept for the owner');
  const ownerPhone = '0309' + rand();
  const ad = await call('POST', '/admin/businesses', admin, { ...fields(), ownerPhone, makePassword: false });
  const list = await call('GET', '/admin/businesses?type=home-services', admin);
  ok('admin list shows terms not accepted', list.find((b) => b.id === ad.storeId)?.terms_version === null);
  const adminTry = await raw('POST', `/my/businesses/${ad.storeId}/terms/accept`, admin, { version: cur.version });
  ok('admin cannot accept for the owner', adminTry.status === 403, String(adminTry.status));
  const other = await raw('POST', `/my/businesses/${ad.storeId}/terms/accept`, a1.accessToken, { version: cur.version });
  ok('another business owner cannot accept', other.status === 403, String(other.status));
  const ot = await login(ownerPhone);
  const mo = await call('GET', `/my/businesses/${ad.storeId}/terms`, ot);
  ok('the owner sees the terms waiting', mo.upToDate === false && mo.canAccept === true);
  await call('POST', `/my/businesses/${ad.storeId}/terms/accept`, ot, { version: cur.version });
  ok('the owner accepted in the panel', (await call('GET', '/admin/businesses?type=home-services', admin)).find((b) => b.id === ad.storeId)?.terms_version === cur.version);

  console.log('--- 6. Admin publishes a new version: everyone is asked again');
  const vendorTry = await raw('POST', '/admin/terms', a1.accessToken, { title: 'x', bodyUr: 'x'.repeat(30), bodyEn: 'x'.repeat(30) });
  ok('a business cannot publish terms', vendorTry.status === 403 || vendorTry.status === 401, String(vendorTry.status));
  const pub = await call('POST', '/admin/terms', admin, { title: cur.title, bodyUr: cur.body_ur + '\n9. ٹیسٹ نکتہ۔', bodyEn: cur.body_en + '\n9. Test point.', note: 'test' });
  ok('new version published', pub.version === cur.version + 1, `v${pub.version}`);
  const m1b = await call('GET', `/my/businesses/${a1.storeId}/terms`, a1.accessToken);
  ok('earlier acceptance kept, but asked again', m1b.upToDate === false && m1b.accepted?.version === cur.version && m1b.current.version === pub.version);
  const oldAccept = await raw('POST', `/my/businesses/${a1.storeId}/terms/accept`, a1.accessToken, { version: cur.version });
  ok('accepting the old version is refused', oldAccept.status === 409);
  await call('POST', `/my/businesses/${a1.storeId}/terms/accept`, a1.accessToken, { version: pub.version });
  ok('new version accepted', (await call('GET', `/my/businesses/${a1.storeId}/terms`, a1.accessToken)).upToDate === true);
  const h = await call('GET', '/admin/terms', admin);
  ok('admin sees versions and counts', h.versions[0].version === pub.version && h.versions[0].accepted >= 1 && h.businesses >= h.on_current, JSON.stringify({ n: h.businesses, cur: h.on_current }));

  console.log(failures ? `\n${failures} FAILED` : '\nALL PASSED');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
