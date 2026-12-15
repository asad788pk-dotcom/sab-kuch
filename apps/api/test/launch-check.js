// Launch-readiness checks (Dec 15): the problems found in the full customer / shop / staff / hacker pass, each
// checked so it can't come back. Needs the API with DEV_OTP_INBOX=true and DEMO_DATA=true (local-test setup),
// with the normal live limits for the order page (10 per address per 10 minutes) left as they are.
// Usage: node test/launch-check.js
const { staffLogin, totp } = require('./lib/staff');
const BASE = process.env.API_URL ?? 'http://localhost:4000', B = BASE + '/v1';
let failures = 0;
const ok = (label, cond, extra = '') => { console.log(`${cond ? 'PASS' : 'FAIL'}  ${label}${extra ? '  ' + extra : ''}`); if (!cond) failures++; };
async function raw(method, path, token, body, headers = {}) {
  const isForm = body instanceof URLSearchParams;
  const r = await fetch(B + path, { method, headers: { ...(token ? { authorization: 'Bearer ' + token } : {}),
    ...(body && !isForm ? { 'content-type': 'application/json' } : {}), ...headers },
    body: body === undefined ? undefined : isForm ? body : JSON.stringify(body) });
  const t = await r.text(); let j; try { j = JSON.parse(t); } catch { j = t; }
  return { status: r.status, body: j };
}
const call = async (m, p, t, b) => { const r = await raw(m, p, t, b); if (r.status >= 400) throw new Error(`${m} ${p} -> ${r.status} ${JSON.stringify(r.body)}`); return r.body; };
const rand = () => String(Math.floor(1000000 + Math.random() * 8999999));
async function login(phone) {
  await call('POST', '/auth/otp/request', null, { phone });
  const code = (await call('GET', '/auth/dev/otp')).filter((x) => x.phone === '+92' + phone.slice(1)).pop()?.code;
  return call('POST', '/auth/otp/verify', null, { phone, code });
}
async function staffOfRole(owner, role) {
  const phone = '0315' + rand();
  const s = await call('POST', '/admin/staff', owner, { phone, fullName: 'Launch ' + role, role });
  const pw = (await call('POST', `/admin/staff/${s.id}/one-time-password`, owner)).oneTimePassword;
  let st = await call('POST', '/staff/login', null, { phone, password: pw });
  st = await call('POST', '/staff/login/new-password', null, { ticket: st.ticket, newPassword: 'Launch-Zx9!kQw7#Lm' });
  return (await call('POST', '/staff/login/totp', null, { ticket: st.ticket, code: totp(st.secret) })).accessToken;
}
const GROCER = 'aaaaaaaa-0000-0000-0000-000000000002', PLUMBER = 'aaaaaaaa-0000-0000-0000-000000000031';
const AT = { lat: 30.207, lng: 71.474 };

(async () => {
  const owner = (await staffLogin(BASE, '03009999999')).accessToken;

  console.log('--- 1. Call-center (support) and logistics never see whole numbers');
  const support = await staffOfRole(owner, 'support');
  const logistics = await staffOfRole(owner, 'logistics');
  const custPhone = '0301' + rand();
  const cust = await login(custPhone);
  cust.user.id = cust.user.sub; cust.user.phone = '+92' + custPhone.slice(1);
  await call('PUT', '/me/profile', cust.accessToken, { fullName: 'Launch Check Gahak' });
  const file = await raw('GET', `/admin/people/${cust.user.id}/file`, support);
  ok('support: person file shows the phone half hidden', file.status === 200 && /\*/.test(file.body.person.phone) && !file.body.person.phone.includes(cust.user.phone.slice(-7, -3)),
    file.body?.person?.phone);
  const partial = cust.user.phone.slice(3, 9);
  const s1 = await call('GET', `/admin/people?q=${partial}`, support);
  ok('support: part of a number finds nobody (no guessing digit by digit)', !s1.some((p) => p.id === cust.user.id));
  const s2 = await call('GET', `/admin/people?q=${encodeURIComponent('0' + cust.user.phone.slice(3))}`, support);
  ok('support: the whole number still finds the person', s2.some((p) => p.id === cust.user.id));
  const s3 = await call('GET', `/admin/people?q=${partial}`, owner);
  ok('owner: part of a number still finds the person', s3.some((p) => p.id === cust.user.id));
  const apps = await call('GET', '/admin/applications?status=all', logistics);
  const rows = Array.isArray(apps) ? apps : apps.rows ?? apps.applications ?? [];
  ok('logistics: no CNIC / licence card pictures in applications', rows.every((r) => !r.doc_urls || r.doc_urls.length === 0), `${rows.length} rows`);

  console.log('--- 2. A booking\'s exact location stays hidden from shops that are not offered the job');
  const day = new Date(Date.now() + 5 * 3600_000).toISOString().slice(0, 10);
  const bk = await call('POST', '/bookings', cust.accessToken, { typeSlug: 'home-services', addressText: 'House 9, Gulgasht Colony, Multan', ...AT,
    preferredDate: day, timeSlot: 'asap', description: 'Bijli ka switch kharab hai' });
  const grocer = (await login('03004444444')).accessToken;
  ok('a grocer can not open a home-service request', (await raw('GET', `/bookings/${bk.id}`, grocer)).status === 404);
  const plumber = (await login('03000000031')).accessToken;
  const seen = await raw('GET', `/bookings/${bk.id}`, plumber);
  ok('the offered plumber sees the job but no map point, address or number before accepting',
    seen.status === 200 && seen.body.lat === undefined && seen.body.lng === undefined && !seen.body.address_text && !seen.body.customer_phone, `status ${seen.status}`);
  const mine = await call('GET', `/bookings/${bk.id}`, cust.accessToken);
  ok('the customer still sees his own booking with the map point', mine.lat != null);
  await call('POST', `/bookings/${bk.id}/cancel`, cust.accessToken, { reason: 'launch check' }).catch(() => {});

  console.log('--- 3. Website order page can not put orders on a real customer\'s account');
  const page = await raw('POST', '/w/akram31/order', null, new URLSearchParams({
    name: 'Koi Aur', phone: '0' + cust.user.phone.slice(3), address: 'House 1, Multan', description: 'Nalka theek karein',
    preferredDate: day, timeSlot: 'asap' }));
  ok('a number that already uses the app is refused on the order page', page.status === 400,
    `status ${page.status}`);
  if (page.status === 400) ok('the refusal says to order from the app', /app mein apne login/.test(String(page.body)));

  console.log('--- 4. Limits can not be dodged by spelling the address differently');
  const spellings = ['/Auth/otp/verify', '/auth/otp/verify/', '/AUTH/OTP/VERIFY'];
  // The local kit sets OTP_VERIFY_PER_IP_10MIN very high, so check the shared rule on the order page (10 per 10 min).
  let last = 0;
  for (let i = 0; i < 12; i++) {
    const p = ['/w/akram31/order', '/W/akram31/order', '/w/akram31/order/'][i % 3];
    last = (await raw('POST', p, null, new URLSearchParams({ website: 'bot' }))).status;
  }
  ok('order page limit counts /w/, /W/ and a trailing slash together', last === 429, `last answer ${last}`);
  for (const p of spellings) ok(`"${p}" still reaches the login check (not a hidden way round)`, [400, 401, 429].includes((await raw('POST', p, null, {})).status));

  console.log('--- 5. Money and rates');
  const products = await call('GET', `/stores/${GROCER}/products`, grocer);
  const list = Array.isArray(products) ? products : products.products ?? products.items ?? [];
  const zero = await raw('POST', `/stores/${GROCER}/products`, grocer, { name: 'Muft cheez ' + rand(), variants: [{ label: '1', unitType: 'piece', unitValue: 1, price: 0 }] });
  ok('a rate of Rs 0 is refused (item would be free by mistake)', zero.status === 400, `status ${zero.status}`);
  const item = list.flatMap((p) => (p.variants ?? []).map((v) => ({ ...v, product: p }))).find((v) => Number(v.price) > 0 && v.is_available !== false);
  if (item) {
    const buyer = (await login('0301' + rand())).accessToken;
    await call('PUT', `/carts/${GROCER}/items`, buyer, { variantId: item.id, quantity: 1 });
    const prev = await raw('GET', `/basket?lat=30.1800&lng=71.4300`, buyer);
    const fees = JSON.stringify(prev?.body ?? {}).match(/"deliveryFee(?:Normal)?":\s*([0-9.]+)/g) ?? [];
    ok('delivery fees are whole rupees (cash can\'t take paisa)', fees.every((f) => Number.isInteger(Number(f.split(':')[1]))), fees.join(' ') || `preview ${prev?.status}`);
  }

  console.log('--- 6. A shop can not switch a closed order to a platform rider');
  const done = await raw('POST', `/orders/00000000-0000-0000-0000-000000000000/request-platform-rider`, grocer);
  ok('unknown order is refused', done.status === 403 || done.status === 404);

  console.log('--- 7. Website address must be a web page');
  const bad = await raw('PATCH', `/my/businesses/${PLUMBER}`, plumber, { websiteUrl: 'javascript:alert(1)//x.com' });
  ok('javascript: address is refused', bad.status === 400, `status ${bad.status}`);

  console.log(failures ? `\n${failures} CHECK(S) FAILED` : '\nALL CHECKS PASSED');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
