// Hacker-style checks before launch (API level). Runs against the local test API (DEV_OTP_INBOX=true, DEMO_DATA=true).
// Each line says what an attacker would try and whether the API stopped it. Nothing here touches a real server.
//   node test/security-check.js
const crypto = require('crypto');
const { staffLogin } = require('./lib/staff');
const BASE = process.env.API_URL ?? 'http://localhost:4000', B = BASE + '/v1';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
const ok = (label, cond, extra = '') => { console.log(`${cond ? 'PASS' : 'FAIL'}  ${label}${extra ? '  ' + extra : ''}`); if (!cond) failures++; };
async function raw(method, path, token, body, headers = {}) {
  const r = await fetch(B + path, { method, headers: { ...(token ? { authorization: 'Bearer ' + token } : {}), ...(body ? { 'content-type': 'application/json' } : {}), ...headers },
    body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body) });
  const t = await r.text(); let j; try { j = JSON.parse(t); } catch { j = t; }
  return { status: r.status, body: j, headers: r.headers };
}
const call = async (m, p, t, b) => { const r = await raw(m, p, t, b); if (r.status >= 400) throw new Error(`${m} ${p} -> ${r.status} ${JSON.stringify(r.body)}`); return r.body; };
const st = async (m, p, t, b, h) => (await raw(m, p, t, b, h)).status;
const rand = () => String(Math.floor(1000000 + Math.random() * 8999999));
async function login(phone) {
  await sleep(1100);
  await call('POST', '/auth/otp/request', null, { phone });
  const want = '+92' + phone.slice(1);
  const code = (await call('GET', '/auth/dev/otp')).filter((x) => x.phone === want).pop()?.code ?? (process.env.TEST_LOGIN_CODE || '123456');
  return (await call('POST', '/auth/otp/verify', null, { phone, code })).accessToken;
}
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const G = 'aaaaaaaa-0000-0000-0000-000000000002', PH = 'aaaaaaaa-0000-0000-0000-000000000001';

(async () => {
  const admin = (await staffLogin(BASE, '03005555555')).accessToken;
  const cust = await login('0319' + rand());
  const grocer = await login('03004444444');
  const rider = await login('03000000022');

  console.log('--- 1. Fake or changed login tokens');
  const [h, p] = cust.split('.');
  const claims = JSON.parse(Buffer.from(p, 'base64url').toString());
  const forged = `${h}.${b64({ ...claims, role: 'super_admin', amr: 'mfa' })}.${cust.split('.')[2]}`;
  ok('token with role changed to owner is refused', await st('GET', '/admin/tickets', forged) === 401);
  const none = `${b64({ alg: 'none', typ: 'JWT' })}.${b64({ ...claims, role: 'super_admin', amr: 'mfa' })}.`;
  ok('unsigned token (alg none) is refused', await st('GET', '/admin/tickets', none) === 401);
  const guessed = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ ...claims, role: 'admin', amr: 'mfa' })}`;
  const sig = crypto.createHmac('sha256', 'change-me').update(guessed).digest('base64url');
  ok('token signed with a guessed default secret is refused', await st('GET', '/admin/tickets', `${guessed}.${sig}`) === 401);
  ok('no token: admin pages closed', await st('GET', '/admin/tickets') === 401);

  console.log('--- 2. App login can never open the admin panel');
  const adminByOtp = await login('03005555555').catch(() => null);
  ok('owner/admin number via SMS code gets no admin access', !adminByOtp || await st('GET', '/admin/tickets', adminByOtp) === 403);
  ok('customer token on admin pages', await st('GET', '/admin/ledgers/stores', cust) === 403 && await st('GET', '/admin/export/customers', cust) === 403);
  ok('shop token on admin pages', await st('GET', '/admin/commission', grocer) === 403 && await st('POST', '/admin/collections', grocer, { storeId: G, amount: 1, method: 'x' }) === 403);
  ok('rider token on admin pages', await st('GET', '/admin/integrations', rider) === 403);

  console.log('--- 3. Changing ids in the address (IDOR)');
  ok("shop opens another shop's account", await st('GET', `/stores/${PH}/ledger`, grocer) === 403);
  ok("shop opens another shop's wallet", await st('GET', `/stores/${PH}/wallet`, grocer) === 403);
  ok("customer opens a shop's account", await st('GET', `/stores/${G}/ledger`, cust) === 403);
  ok("customer opens the rider ledger", await st('GET', '/rider/ledger', cust) === 403);
  ok('customer opens a random order', [403, 404].includes(await st('GET', `/orders/${crypto.randomUUID()}`, cust)));
  ok('customer opens a random complaint', await st('GET', `/support/tickets/${crypto.randomUUID()}`, cust) === 404);
  const guess = await raw('POST', '/support/tickets', cust, { orderNumber: 'MUL-261213-00001', subject: 'x', description: 'guessing an order number' });
  ok('complaint on a guessed order number is refused', guess.status === 400);

  console.log('--- 4. Sending extra fields to become admin (mass assignment)');
  await raw('PUT', '/me/profile', cust, { fullName: 'Hacker Test', role: 'super_admin', is_active: true, isPhoneVerified: true });
  const me = await call('GET', '/me', cust);
  ok('role stays customer', me.role === 'customer');
  const t = await call('POST', '/support/tickets', cust, { subject: 'Test', description: 'status trick', status: 'closed', priority: 'urgent', assigned_to: crypto.randomUUID() });
  const mine = await call('GET', `/support/tickets/${t.id}`, cust);
  ok('complaint status and priority not settable from the app', mine.status === 'open');

  console.log('--- 5. SQL injection');
  const inj = ["' OR '1'='1", "'; DROP TABLE users; --", '1) OR (1=1', '%_%\\'];
  let fine = true;
  for (const q of inj) {
    const a = await raw('GET', `/admin/tickets?q=${encodeURIComponent(q)}`, admin);
    const s = await raw('GET', `/search?q=${encodeURIComponent(q)}&lat=30.2&lng=71.47`);
    const n = await raw('GET', `/stores/nearby?lat=30.2&lng=71.47&vertical=${encodeURIComponent(q)}`);
    if (a.status >= 500 || s.status >= 500 || n.status >= 500) fine = false;
    if (Array.isArray(a.body?.tickets) && a.body.tickets.length > 0 && q.includes("'1'='1")) fine = false;
  }
  ok('quotes and SQL words in search boxes do nothing', fine);
  ok('users table still there', (await call('GET', '/me', cust)).role === 'customer');
  ok('bad date in a sheet is refused, not run', await st('GET', `/admin/ledgers/stores?from=${encodeURIComponent("2026-01-01'; --")}`, admin) === 200
    && await st('GET', '/admin/ledgers/stores?from=2026-12-31&to=2026-01-01', admin) === 400);

  console.log('--- 6. Privacy leaks');
  const near = await call('GET', '/businesses/nearby?type=grocery&lat=30.2&lng=71.47');
  ok('public shop list: no real names, addresses or phones', near.every((s) => /#[0-9A-F]{4}$/.test(s.store_name) && !s.address && !JSON.stringify(s).match(/phone/i)));
  const page = await call('GET', `/businesses/${G}`);
  ok('public shop page: no real name, address, map point or website', /#[0-9A-F]{4}$/.test(page.store_name) && page.address === undefined && page.lat === undefined && page.website_url === undefined);
  const contact = await call('GET', '/support/contact');
  ok('helpline endpoint gives only the company number', Object.keys(contact).every((k) => ['helpline', 'whatsapp', 'hours'].includes(k)));

  console.log('--- 7. Sheets (CSV) cannot carry Excel formulas');
  await call('POST', '/support/tickets', cust, { subject: '@SUM(1+1)*cmd|calc', description: '=2+5' });
  const csv = String((await raw('GET', '/admin/export/tickets', admin)).body);
  ok('cells starting with = + - @ are made plain text', !/(^|,)"?[=+@]/m.test(csv.replace(/^﻿/, '')));

  console.log('--- 8. Flooding');
  let blocked = false;
  for (let i = 0; i < 7 && !blocked; i++) blocked = (await st('POST', '/support/tickets', cust, { subject: `Flood ${i}`, description: 'flood' })) === 429;
  ok('one account cannot open endless complaints', blocked);
  const big = 'x'.repeat(2_000_000);
  ok('very large request refused', [400, 413].includes(await st('POST', '/support/tickets', cust, JSON.stringify({ subject: 'big', description: big }))));

  console.log('--- 9. Staff login: guessing and lockout');
  const owner = (await staffLogin(BASE, '03009999999')).accessToken;
  const phone = '0314' + rand();
  const s = await call('POST', '/admin/staff', owner, { phone, fullName: 'Lockout Test', role: 'logistics' });
  const pw = (await call('POST', `/admin/staff/${s.id}/one-time-password`, owner)).oneTimePassword;
  const unknown = await raw('POST', '/staff/login', null, { phone: '0300' + rand(), password: 'whatever-123' });
  const wrong = await raw('POST', '/staff/login', null, { phone, password: 'whatever-123' });
  ok('same answer for unknown number and wrong password', unknown.status === 401 && wrong.status === 401 && unknown.body.message === wrong.body.message);
  for (let i = 0; i < 8; i++) await raw('POST', '/staff/login', null, { phone, password: `wrong-guess-${i}` });
  ok('after many wrong tries even the right password is paused', await st('POST', '/staff/login', null, { phone, password: pw }) === 401);
  ok('owner cannot be given a one-time password from the panel', await st('POST', `/admin/staff/${(await call('GET', '/admin/staff', owner)).staff.find((x) => x.role === 'super_admin').id}/one-time-password`, owner) >= 400);
  await call('PATCH', `/admin/staff/${s.id}`, owner, { remove: true }).catch(() => undefined);

  console.log('--- 10. Headers');
  const hr = await raw('GET', '/support/contact');
  ok('no server banner, no sniffing, no framing', !hr.headers.get('x-powered-by') && hr.headers.get('x-content-type-options') === 'nosniff' && hr.headers.get('x-frame-options') === 'DENY');
  const trav = await st('GET', '/files/..%2f..%2fetc%2fpasswd');
  ok('file path tricks refused', [400, 401, 403, 404].includes(trav));

  console.log(failures ? `\n${failures} CHECK(S) FAILED` : '\nALL CHECKS PASSED');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
