// Real-screen test: when a pharmacy price arrives, the customer app pops up "Nayi qeemat aa gayi!" with a blinking
// store/amount row; tapping "Bill dekhein" opens the bill. Run with API 4000 + customer web (CUSTOMER_WEB, SERVER for ASK_SERVER builds).
const { chromium } = require('playwright');
const { staffLogin } = require('../../apps/api/test/lib/staff'); // admin panel login: password + authenticator
const API = 'http://localhost:4000/v1';
const WEB = process.env.CUSTOMER_WEB || 'http://localhost:8081/';
const OUT = process.argv[2] || '/tmp/e2e/quote-alert';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const rand = () => String(Math.floor(1000000 + Math.random() * 8999999));
async function call(method, path, token, body, form) {
  const r = await fetch(API + path, { method, headers: { ...(token ? { authorization: 'Bearer ' + token } : {}), ...(body ? { 'content-type': 'application/json' } : {}) }, body: form || (body ? JSON.stringify(body) : undefined) });
  const t = await r.text(); if (!r.ok) throw new Error(`${method} ${path} ${r.status} ${t}`); try { return JSON.parse(t); } catch { return t; }
}
const otpFor = async (phone) => { const want = '+92' + phone.slice(1); for (let i = 0; i < 40; i++) { const c = (await call('GET', '/auth/dev/otp')).filter((x) => x.phone === want).pop(); if (c) return c.code; await sleep(250); } throw new Error('no otp'); };
async function login(phone) { await call('POST', '/auth/otp/request', null, { phone }); return call('POST', '/auth/otp/verify', null, { phone, code: await otpFor(phone) }); }
const check = (name, cond) => { console.log((cond ? 'PASS ' : 'FAIL ') + name); if (!cond) process.exitCode = 1; };
const CUST = { latitude: 30.2010, longitude: 71.4712 };

(async () => {
  require('fs').mkdirSync(OUT, { recursive: true });
  const admin = (await staffLogin(API.replace(/\/v1$/, ''), '03005555555')).accessToken;
  const shopPhone = '0303' + rand(), custPhone = '0301' + rand();
  const st = await call('POST', '/admin/stores', admin, { storeName: 'Chamak Medical (test)', ownerName: 'Chamak', ownerCnic: '3630212345671', licenseNo: 'DSL-CH-1',
    address: 'Hussain Agahi, Multan', lat: 30.1985, lng: 71.47, is24Hours: false, hasOwnRiders: false, ownerIsPharmacist: true, pharmacistRegNo: 'PPC-90011', ownerPhone: shopPhone });
  const shopTok = (await login(shopPhone)).accessToken;
  await call('PATCH', `/stores/${st.storeId}/open`, shopTok, { isOpen: true });
  const c = await login(custPhone);
  await call('PUT', '/me/profile', c.accessToken, { fullName: 'Test Customer', address: { addressLine: 'House 1, Hussain Agahi, Multan', lat: CUST.latitude, lng: CUST.longitude } });
  const fd = new FormData();
  for (const [k, v] of Object.entries({ kind: 'medicine_list', lat: String(CUST.latitude), lng: String(CUST.longitude), addressText: 'House 1, Multan', items: JSON.stringify([{ name: 'Panadol 500mg', quantity: 2, unit: 'strip' }]) })) fd.append(k, v);
  const rx = await call('POST', '/prescriptions', c.accessToken, null, fd);

  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 420, height: 860 }, geolocation: CUST, permissions: ['geolocation'] });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => console.log('[page error]', String(e).slice(0, 200)));
  await p.goto(WEB);
  await p.locator('flt-semantics-placeholder').waitFor({ state: 'attached', timeout: 30000 });
  await p.evaluate(() => document.querySelector('flt-semantics-placeholder').click());
  if (process.env.SERVER) {
    const srv = p.locator('input').first();
    await srv.waitFor({ timeout: 20000 }); await srv.click(); await p.waitForTimeout(400);
    await p.keyboard.type(process.env.SERVER, { delay: 40 });
  }
  await p.locator('input[aria-label="Mobile number"]').click(); await p.waitForTimeout(500);
  await p.keyboard.type(custPhone, { delay: 50 });
  await p.getByRole('button', { name: 'Code bhejein' }).click();
  await p.getByRole('button', { name: 'Login' }).waitFor({ timeout: 15000 }); await p.waitForTimeout(500);
  await p.locator('input').last().click(); await p.waitForTimeout(400);
  await p.keyboard.type(await otpFor(custPhone), { delay: 50 });
  await p.getByRole('button', { name: 'Login' }).click();
  await p.waitForTimeout(4000);
  await p.goto(WEB.replace(/\/$/, '') + '/#/rx/' + rx.id); // open the request's status screen
  await p.waitForTimeout(5000);
  await p.screenshot({ path: `${OUT}/1-waiting.png` });

  // pharmacy sends its price
  await call('POST', `/pharmacy/${st.storeId}/rx-requests/${rx.id}/accept`, shopTok);
  await call('POST', `/pharmacy/${st.storeId}/rx-requests/${rx.id}/quotation`, shopTok, {
    lines: [{ ai_line_index: 0, action: 'confirmed', medicine_name: 'Panadol 500mg', quantity: 2, unit_label: 'strip', unit_price: 60 }], deliveryMode: 'platform_rider', etaMinutes: 40 });
  const see = (t) => p.getByText(t).or(p.getByLabel(t)).first();
  const t0 = Date.now();
  await see('Nayi qeemat aa gayi!').waitFor({ timeout: 20000 }).catch(() => {});
  const popped = await see('Nayi qeemat aa gayi!').isVisible().catch(() => false);
  check(`popup appears (${((Date.now() - t0) / 1000).toFixed(1)} s)`, popped);
  await p.waitForTimeout(700); await p.screenshot({ path: `${OUT}/2-popup-a.png` });
  await p.waitForTimeout(900); await p.screenshot({ path: `${OUT}/3-popup-b.png` });
  await p.getByRole('button', { name: 'Baad mein' }).click().catch(() => {});
  await p.waitForTimeout(1000); await p.screenshot({ path: `${OUT}/4-card-blinking.png` });
  await see('Dabayein: bill dekhein aur order lagayein ›').click();
  await p.waitForTimeout(2500); await p.screenshot({ path: `${OUT}/5-bill.png` });
  check('tapping the card opens the bill', await see(/Order lagayein/).isVisible().catch(() => false));
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
