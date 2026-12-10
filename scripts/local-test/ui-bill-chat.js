// Real-screen test: fast pricing (price memory), chat text + voice both sides, customer edits the bill, order = edited bill.
// Run: node scripts/local-test/ui-bill-chat.js [screenshot dir]  (API 4000, panel 3001, customer web 8081 running)
const { staffLogin } = require('../../apps/api/test/lib/staff'); // admin panel login: password + authenticator
const { chromium } = require('playwright');
const API = 'http://localhost:4000/v1';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const rand = () => String(Math.floor(1000000 + Math.random() * 8999999));
async function call(method, path, token, body, form) {
  const r = await fetch(API + path, { method, headers: { ...(token ? { authorization: 'Bearer ' + token } : {}), ...(body ? { 'content-type': 'application/json' } : {}) }, body: form || (body ? JSON.stringify(body) : undefined) });
  const t = await r.text(); if (!r.ok) throw new Error(`${method} ${path} ${r.status} ${t}`); try { return JSON.parse(t); } catch { return t; }
}
const otpFor = async (phone) => { const want = '+92' + phone.slice(1); for (let i = 0; i < 40; i++) { const c = (await call('GET', '/auth/dev/otp')).filter((x) => x.phone === want).pop(); if (c) return c.code; await sleep(250); } throw new Error('no otp'); };
async function login(phone) { await call('POST', '/auth/otp/request', null, { phone }); return call('POST', '/auth/otp/verify', null, { phone, code: await otpFor(phone) }); }
const OUT = process.argv[2] || '/tmp/e2e/bill';
const SHOP = { lat: 30.1985, lng: 71.4700 };
const CUST = { latitude: 30.2010, longitude: 71.4712 };
const sendList = (token, items) => { const fd = new FormData();
  for (const [k, v] of Object.entries({ kind: 'medicine_list', lat: String(CUST.latitude), lng: String(CUST.longitude), addressText: 'House 1, Hussain Agahi, Multan', items: JSON.stringify(items) })) fd.append(k, v);
  return call('POST', '/prescriptions', token, null, fd); };
const flt = (p) => p.evaluate(() => document.querySelector('flt-semantics-placeholder')?.click());
const check = (name, cond) => { console.log((cond ? 'PASS ' : 'FAIL ') + name); if (!cond) process.exitCode = 1; };

(async () => {
  require('fs').mkdirSync(OUT, { recursive: true });
  // sandbox only (RESET_OPEN_RX=1): close requests left open by earlier test runs so their popups don't queue up
  if (process.env.RESET_OPEN_RX) require('child_process').execSync(`sudo -u postgres psql -d sab_kuch -qc "update prescription_requests set status='expired' where status in ('uploaded','ocr_processing','broadcasted','quoted')"`);
  const admin = (await staffLogin(API.replace(/\/v1$/, ''), '03005555555')).accessToken;
  const shopPhone = '0303' + rand(), custPhone = '0301' + rand();
  const st = await call('POST', '/admin/stores', admin, { storeName: 'Ahsan Medical (test)', ownerName: 'Ahsan', ownerCnic: '3630212345679', licenseNo: 'DSL-AH-1',
    address: 'Hussain Agahi, Multan', lat: SHOP.lat, lng: SHOP.lng, is24Hours: false, hasOwnRiders: false, ownerIsPharmacist: true, pharmacistRegNo: 'PPC-90001', ownerPhone: shopPhone });
  const shopTok = (await login(shopPhone)).accessToken;
  // shop opened in the panel below
  const c = await login(custPhone);
  await call('PUT', '/me/profile', c.accessToken, { fullName: 'Test Customer', address: { addressLine: 'House 1, Hussain Agahi, Multan', lat: CUST.latitude, lng: CUST.longitude } });

  const browser = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
  // ---- Pharmacy panel login + open shop
  const pctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, permissions: ['microphone'] });
  const ph = await pctx.newPage(); global.pages = [ph];
  ph.on('console', (m) => m.type() === 'error' && console.log('[panel console]', m.text().slice(0, 160)));
  await ph.goto('http://localhost:3001/login/');
  await ph.locator('input[inputmode="tel"]').fill(shopPhone);
  await ph.getByRole('button', { name: 'Code bhejein' }).click();
  await ph.locator('input[inputmode="numeric"]').waitFor();
  await ph.locator('input[inputmode="numeric"]').fill(await otpFor(shopPhone));
  await ph.getByRole('button', { name: 'Login' }).click();
  await ph.waitForURL(/prescriptions/, { timeout: 15000 });
  await ph.getByRole('switch').waitFor({ timeout: 10000 });
  if (!(await ph.getByText('Dukaan khuli hai').isVisible())) { await ph.getByRole('switch').click(); await ph.getByText('Dukaan khuli hai').waitFor(); }

  // ---- Earlier sale: this shop priced Panadol at Rs 60/strip once (fills its price memory)
  const old = await sendList(c.accessToken, [{ name: 'Panadol 500mg', quantity: 1, unit: 'strip' }]);
  await ph.getByText('Naya nuskha aaya').waitFor({ timeout: 15000 });
  await call('POST', `/pharmacy/${st.storeId}/rx-requests/${old.id}/accept`, shopTok);
  await call('POST', `/pharmacy/${st.storeId}/rx-requests/${old.id}/quotation`, shopTok, {
    lines: [{ ai_line_index: 0, action: 'confirmed', medicine_name: 'Panadol 500mg', quantity: 1, unit_label: 'strip', unit_price: 60 }], deliveryMode: 'platform_rider', etaMinutes: 40 });
  await ph.reload(); await sleep(2000);

  // ---- New order: typed list of 3 medicines
  const t0 = Date.now();
  const rx = await sendList(c.accessToken, [{ name: 'Panadol 500mg', quantity: 2, unit: 'strip' }, { name: 'Risek 20mg', quantity: 1, unit: 'strip' }, { name: 'Augmentin 625mg', quantity: 1, unit: 'pack' }]);
  await ph.getByText('Naya nuskha aaya').waitFor({ timeout: 15000 });
  console.log(`panel: popup after ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  await ph.getByRole('button', { name: 'Qubool karein' }).click();
  await ph.getByText('Qeemat bhejne ka waqt').waitFor({ timeout: 15000 });
  await ph.locator('input[data-price]').first().waitFor({ timeout: 10000 });
  await sleep(1000);
  const prices = await ph.locator('input[data-price]').evaluateAll((els) => els.map((e) => e.value));
  console.log('prices before typing:', JSON.stringify(prices));
  check('Panadol price comes from memory (60)', prices[0] === '60');
  await ph.screenshot({ path: `${OUT}/1-panel-memory-price.png`, fullPage: true });

  // fast entry: type Risek price, Enter jumps to Augmentin, type it
  await ph.getByLabel('Dawai 2 qeemat').click(); await ph.keyboard.type('45'); await ph.keyboard.press('Enter');
  const focused = await ph.evaluate(() => document.activeElement?.getAttribute('aria-label'));
  check('Enter jumps to next price', focused === 'Dawai 3 qeemat');
  await ph.keyboard.type('320');
  await ph.getByLabel('Zyada karein').first().click(); // Panadol 2 -> 3 strips
  check('Panadol quantity raised to 3', (await ph.getByLabel('Dawai 1 tadaad').inputValue()) === '3');

  // ---- Chat: pharmacy writes + voice note
  if (!(await ph.getByLabel('Customer ke liye paigham').isVisible())) await ph.getByText('Customer se baat karein').click();
  await ph.getByLabel('Customer ke liye paigham').fill('Panadol ka poora course 3 strip hai, 3 bhej doon?');
  await ph.getByRole('button', { name: 'Bhejein', exact: true }).click();
  await ph.getByText('poora course 3 strip').last().waitFor({ timeout: 8000 });
  await ph.getByLabel('Awaaz record karein').click(); await sleep(2500);
  await ph.getByLabel('Awaaz bhejein').click();
  await ph.locator('audio').first().waitFor({ state: 'attached', timeout: 10000 });
  check('pharmacy voice note sent', (await ph.locator('audio').count()) >= 1);
  await sleep(800);
  await ph.screenshot({ path: `${OUT}/2-panel-chat.png`, fullPage: true });

  // ---- Customer app: login, open request, chat
  const cctx = await browser.newContext({ viewport: { width: 420, height: 860 }, geolocation: CUST, permissions: ['geolocation', 'microphone'] });
  const cu = await cctx.newPage(); global.pages.push(cu);
  await cu.goto('http://localhost:8081/');
  await cu.locator('flt-semantics-placeholder').waitFor({ state: 'attached', timeout: 30000 }); await flt(cu);
  await cu.locator('input[aria-label="Mobile number"]').waitFor({ timeout: 20000 });
  await cu.locator('input[aria-label="Mobile number"]').click(); await cu.waitForTimeout(600);
  await cu.keyboard.type(custPhone, { delay: 60 });
  await cu.getByRole('button', { name: 'Code bhejein' }).click();
  await cu.locator('input[aria-label="SMS code"]').waitFor({ timeout: 15000 });
  await cu.locator('input[aria-label="SMS code"]').click(); await cu.waitForTimeout(600);
  await cu.keyboard.type(await otpFor(custPhone), { delay: 60 });
  await cu.getByRole('button', { name: 'Login' }).click();
  await cu.waitForTimeout(4000);
  await cu.goto(`http://localhost:8081/#/rx/${rx.id}`);
  await cu.waitForTimeout(3000); await flt(cu); await cu.waitForTimeout(2500);
  const chatBtn = cu.getByRole('button', { name: /Ahsan Medical \(test\) se baat karein/ });
  await chatBtn.waitFor({ timeout: 15000 });
  await cu.screenshot({ path: `${OUT}/3-customer-unread-badge.png` });
  await chatBtn.click();
  await cu.waitForTimeout(3000);
  const txt = await cu.evaluate(() => document.body.innerText + ' ' + [...document.querySelectorAll('flt-semantics')].map((e) => e.getAttribute('aria-label') || '').join(' '));
  check('customer sees pharmacy text', /poora course 3 strip/.test(txt));
  check('customer sees voice note', /Awaaz/.test(txt));
  await cu.locator('input[aria-label="Paigham likhein"], textarea[aria-label="Paigham likhein"]').first().click(); await cu.waitForTimeout(600);
  await cu.keyboard.type('Panadol 2 strip kafi hain, Augmentin nahi chahiye', { delay: 30 });
  await cu.getByRole('button', { name: 'Bhejein', exact: true }).click();
  await cu.waitForTimeout(1500);
  await cu.getByRole('button', { name: 'Awaaz record karein' }).click(); await cu.waitForTimeout(2500);
  await cu.getByRole('button', { name: 'Awaaz bhejein' }).click(); await cu.waitForTimeout(2500);
  await cu.screenshot({ path: `${OUT}/4-customer-chat.png` });

  // panel receives both
  await ph.getByText('Augmentin nahi chahiye').waitFor({ timeout: 10000 });
  await ph.waitForFunction(() => document.querySelectorAll('audio').length >= 2, null, { timeout: 10000 });
  check('pharmacy got customer text + voice', true);
  const chatApi = await call('GET', `/pharmacy/${st.storeId}/rx-requests/${rx.id}/chat`, shopTok);
  console.log('chat in DB:', chatApi.map((m) => `${m.sender}:${m.body ? 'text' : 'voice ' + m.audio_sec + 's'}`).join(', '));
  check('4 chat messages saved', chatApi.length === 4);
  check('chat in time order', chatApi.map((m) => m.sender).join() === 'store,store,customer,customer');
  const au = await fetch(chatApi[1].audio_url.startsWith('http') ? chatApi[1].audio_url : 'http://localhost:4000' + chatApi[1].audio_url);
  check('voice file served as audio (' + au.headers.get('content-type') + ', ' + (await au.arrayBuffer()).byteLength + ' bytes)', au.ok && /audio/.test(au.headers.get('content-type')));
  await sleep(500);
  await ph.screenshot({ path: `${OUT}/5-panel-reply.png`, fullPage: true });

  // ---- Pharmacist sends the bill
  await ph.getByRole('button', { name: 'Jin ki qeemat hai, sab sahi' }).click();
  await ph.getByRole('button', { name: 'Approve kar ke qeemat bhejein' }).scrollIntoViewIfNeeded();
  await ph.screenshot({ path: `${OUT}/5b-panel-bill-ready.png` });
  await ph.getByRole('button', { name: 'Approve kar ke qeemat bhejein' }).click();
  await sleep(2500);
  const mem = await call('GET', `/pharmacy/${st.storeId}/price-memory?q=risek`, shopTok);
  check('Risek price remembered for next time', mem.some((m) => Number(m.unit_price) === 45));

  // ---- Customer: open the bill, reduce Panadol 3 -> 2, remove Augmentin, order
  await cu.goBack(); await cu.waitForTimeout(4000); await flt(cu); await cu.waitForTimeout(1500);
  await cu.screenshot({ path: `${OUT}/6-customer-quote-arrived.png` });
  const card = cu.getByRole('button', { name: /Ahsan Medical \(test\).*Rs/ }).first();
  if (await card.count()) await card.click(); else await cu.getByText(/Rs/).last().click();
  await cu.getByRole('button', { name: /Order lagayein/ }).waitFor({ timeout: 15000 });
  await cu.screenshot({ path: `${OUT}/7-customer-bill.png` });
  const minus = cu.getByRole('button', { name: 'Kam karein' });
  await minus.first().click(); await cu.waitForTimeout(500);              // Panadol 3 -> 2
  await cu.getByRole('button', { name: 'Hata dein' }).last().click();    // Augmentin (qty 1) removed
  await cu.waitForTimeout(800);
  await cu.screenshot({ path: `${OUT}/8-customer-bill-edited.png` });
  const label = await cu.getByRole('button', { name: /Order lagayein/ }).getAttribute('aria-label').catch(() => '');
  console.log('order button:', label || await cu.getByRole('button', { name: /Order lagayein/ }).textContent());
  await cu.getByRole('button', { name: /Order lagayein/ }).click();
  await cu.waitForTimeout(5000); await flt(cu);
  await cu.screenshot({ path: `${OUT}/9-customer-order.png` });

  const orders = await call('GET', '/orders/mine', c.accessToken);
  const o = await call('GET', `/orders/${(orders.items || orders)[0].id}`, c.accessToken);
  console.log('order items:', o.items.map((i) => `${i.product_name} x${i.quantity} = ${i.line_total}`).join(' | '));
  const names = o.items.map((i) => (i.product_name || '').toLowerCase());
  check('order has Panadol x2 (edited)', o.items.some((i) => /panadol/i.test(i.product_name) && i.quantity === 2));
  check('order has Risek x1', o.items.some((i) => /risek/i.test(i.product_name) && i.quantity === 1));
  check('Augmentin removed', !names.some((n) => n.includes('augmentin')));
  await ph.getByText('Naya order aaya').waitFor({ timeout: 15000 });
  await sleep(800);
  await ph.screenshot({ path: `${OUT}/10-panel-order-popup.png` });
  console.log(process.exitCode ? 'SOME CHECKS FAILED' : 'ALL UI STEPS PASSED');
  await browser.close();
})().catch(async (e) => { console.error('FAIL', e.message.slice(0,300)); try { for (const [i,p] of (global.pages||[]).entries()) await p.screenshot({ path: OUT + '/fail-' + i + '.png' }); } catch {} process.exit(1); });
