// Fast pricing + customer-edited bill + chat (text and voice) between customer and pharmacy.
// Needs the API running with DEV_OTP_INBOX=true and DEMO_DATA=true. Usage: node test/bill-chat.js
const { staffLogin } = require('./lib/staff'); // admin panel login: password + authenticator
const { io } = require('socket.io-client');
const BASE = process.env.API_URL ?? 'http://localhost:4000', B = BASE + '/v1';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
const ok = (label, cond, extra = '') => { console.log(`${cond ? 'PASS' : 'FAIL'}  ${label}${extra ? '  ' + extra : ''}`); if (!cond) failures++; };
async function call(method, path, token, body) {
  const isForm = body instanceof FormData;
  const r = await fetch(B + path, { method, headers: { ...(token ? { authorization: 'Bearer ' + token } : {}), ...(body && !isForm ? { 'content-type': 'application/json' } : {}) },
    body: body ? (isForm ? body : JSON.stringify(body)) : undefined });
  const t = await r.text(); let j; try { j = JSON.parse(t); } catch { j = t; }
  if (!r.ok) { const e = new Error(`${method} ${path} -> ${r.status} ${t}`); e.status = r.status; throw e; }
  return j;
}
async function login(phone) {
  await call('POST', '/auth/otp/request', null, { phone });
  const want = '+92' + phone.slice(1);
  const code = (await call('GET', '/auth/dev/otp')).filter((x) => x.phone === want).pop().code;
  return call('POST', '/auth/otp/verify', null, { phone, code });
}
const rand = () => String(Math.floor(1000000 + Math.random() * 8999999));
const AT = { lat: 30.1600 + Math.random() * 0.01, lng: 71.5300 };
const sendList = (token, items) => { const fd = new FormData();
  for (const [k, v] of Object.entries({ kind: 'medicine_list', lat: String(AT.lat), lng: String(AT.lng), addressText: 'House 3, Mumtazabad, Multan', items: JSON.stringify(items) })) fd.append(k, v);
  return call('POST', '/prescriptions', token, fd); };

(async () => {
  const admin = (await staffLogin(BASE, '03005555555')).accessToken;
  const shopPhone = '0303' + rand();
  const st = await call('POST', '/admin/stores', admin, { storeName: `Bill Test Pharmacy ${rand()}`, ownerName: 'Owner', ownerCnic: '3630212345679', licenseNo: 'DSL-B-1',
    address: 'Mumtazabad, Multan', lat: AT.lat + 0.002, lng: AT.lng, is24Hours: false, hasOwnRiders: false, ownerIsPharmacist: true, pharmacistRegNo: 'PPC-77777', ownerPhone: shopPhone });
  await call('PATCH', `/admin/stores/${st.storeId}`, admin, { serviceRadiusM: 3000 });
  const shop = (await login(shopPhone)).accessToken;
  await call('PATCH', `/stores/${st.storeId}/open`, shop, { isOpen: true });
  const cust = await login('0301' + rand());
  await call('PUT', '/me/profile', cust.accessToken, { fullName: 'Bill Customer' });
  const ev = []; const cs = io(BASE + '/rt', { auth: { token: cust.accessToken } }); cs.onAny((e, p) => ev.push(['cust', e, p]));
  const ss = io(BASE + '/rt', { auth: { token: shop } }); ss.onAny((e, p) => ev.push(['shop', e, p]));
  await sleep(500);
  const items = [{ name: 'Panadol 500mg', quantity: 2, unit: 'strip' }, { name: 'Risek 20mg', quantity: 1, unit: 'strip' }];

  console.log('--- 1. First prescription: pharmacist prices by hand, prices are remembered');
  const r1 = await sendList(cust.accessToken, items);
  await call('POST', `/pharmacy/${st.storeId}/rx-requests/${r1.id}/accept`, shop);
  let v = await call('GET', `/pharmacy/${st.storeId}/rx-requests/${r1.id}`, shop);
  ok('no remembered price yet', Object.keys(v.memory ?? {}).length === 0);
  const line = (i, name, qty, unit, price) => ({ ai_line_index: i, action: 'confirmed', medicine_name: name, quantity: qty, unit_label: unit, unit_price: price });
  await call('POST', `/pharmacy/${st.storeId}/rx-requests/${r1.id}/quotation`, shop, { lines: [line(0, 'Panadol 500mg', 2, 'strip', 35), line(1, 'Risek 20mg', 1, 'strip', 280)], deliveryMode: 'platform_rider' });

  console.log('--- 2. Next prescription with the same medicines: prices fill in by themselves');
  const r2 = await sendList(cust.accessToken, items);
  await call('POST', `/pharmacy/${st.storeId}/rx-requests/${r2.id}/accept`, shop);
  v = await call('GET', `/pharmacy/${st.storeId}/rx-requests/${r2.id}`, shop);
  ok('remembered Panadol price', v.memory?.['0']?.unit_price === 35 && v.memory['0'].unit_label === 'strip', JSON.stringify(v.memory));
  ok('remembered Risek price', v.memory?.['1']?.unit_price === 280);
  const mem = await call('GET', `/pharmacy/${st.storeId}/price-memory?q=risek`, shop);
  ok('typing "risek" finds the remembered price', mem.some((m) => m.name === 'risek 20mg' && m.unit_price === 280));

  console.log('--- 3. Chat: text and voice, both ways, live');
  const fd = new FormData(); fd.append('body', 'Assalam o alaikum. Poora course (7 din) chahiye ya sirf 3 din ka?');
  await call('POST', `/pharmacy/${st.storeId}/rx-requests/${r2.id}/chat`, shop, fd);
  await sleep(300);
  ok('customer got the message live', ev.some((e) => e[0] === 'cust' && e[1] === 'rx.chat' && e[2].message.sender === 'store'));
  let view = await call('GET', `/prescriptions/${r2.id}`, cust.accessToken);
  const me = view.pharmacies.find((p) => p.store_id === st.storeId);
  ok('customer sees 1 unread message from this pharmacy', me && me.can_chat && me.unread === 1);
  const voice = new FormData(); voice.append('audioSec', '4');
  voice.append('audio', new Blob([Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.alloc(2044, 1)])], { type: 'audio/webm' }), 'voice.webm');
  const vm = await call('POST', `/prescriptions/${r2.id}/chat/${st.storeId}`, cust.accessToken, voice);
  ok('customer voice message saved', !!vm.audio_url && vm.audio_sec === 4);
  const audio = await fetch(vm.audio_url);
  ok('voice message plays back (webm)', audio.ok && audio.headers.get('content-type') === 'audio/webm');
  const thread = await call('GET', `/pharmacy/${st.storeId}/rx-requests/${r2.id}/chat`, shop);
  ok('pharmacy sees both messages in order', thread.length === 2 && thread[0].sender === 'store' && thread[1].sender === 'customer');
  view = await call('GET', `/prescriptions/${r2.id}`, cust.accessToken);
  await call('GET', `/prescriptions/${r2.id}/chat/${st.storeId}`, cust.accessToken);
  view = await call('GET', `/prescriptions/${r2.id}`, cust.accessToken);
  ok('opening the chat marks it read', view.pharmacies.find((p) => p.store_id === st.storeId).unread === 0);
  try { await call('POST', `/prescriptions/${r2.id}/chat/${st.storeId}`, (await login('0301' + rand())).accessToken, fd); ok('stranger cannot write', false); }
  catch (e) { ok('stranger cannot write', e.status === 403); }

  console.log('--- 4. Customer edits the bill: fewer Panadol, no Risek');
  const q = await call('POST', `/pharmacy/${st.storeId}/rx-requests/${r2.id}/quotation`, shop, {
    lines: [line(0, 'Panadol 500mg', 2, 'strip', 35), line(1, 'Risek 20mg', 1, 'strip', 280)], deliveryMode: 'platform_rider' });
  view = await call('GET', `/prescriptions/${r2.id}`, cust.accessToken);
  const qi = view.quotations[0].items;
  const pan = qi.find((i) => i.medicine_name.startsWith('Panadol')), ris = qi.find((i) => i.medicine_name.startsWith('Risek'));
  try { await call('POST', `/quotations/${q.quotationId}/accept`, cust.accessToken, { paymentMethod: 'COD', items: [{ id: pan.id, quantity: 0 }, { id: ris.id, quantity: 0 }] }); ok('empty bill refused', false); }
  catch (e) { ok('empty bill refused', e.status === 400); }
  const ord = await call('POST', `/quotations/${q.quotationId}/accept`, cust.accessToken, { paymentMethod: 'COD', items: [{ id: pan.id, quantity: 1 }, { id: ris.id, quantity: 0 }] });
  const o = await call('GET', `/orders/${ord.orderId}`, cust.accessToken);
  ok('order has only the edited lines', o.items.length === 1 && o.items[0].quantity === 1 && Number(o.items[0].line_total) === 35);
  ok('order total = 35 + delivery', Number(o.total_amount) === 35 + Number(o.delivery_fee), `Rs ${o.total_amount}`);

  cs.close(); ss.close();
  console.log(failures ? `\n${failures} CHECK(S) FAILED` : '\nALL CHECKS PASSED');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
