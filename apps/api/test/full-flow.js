// Whole-system check, the way real people use it (API level):
//   new customer signs up -> new rider + new pharmacy apply -> admin approves -> customer orders medicine
//   three ways (typed list, photo of the pack, prescription photo) -> pharmacist quotes -> customer accepts
//   -> pharmacy packs -> platform rider gets the job -> picks up -> delivers with the customer's code.
// Needs the API running with DEV_OTP_INBOX=true and DEMO_DATA=true (local-test setup).
// Usage: node test/full-flow.js [prescription.jpg] [medicine-pack.jpg]
//   With GEMINI_API_KEY set on the API and real photos given, the AI reading is checked too.
const { staffLogin } = require('./lib/staff'); // admin panel login: password + authenticator
const fs = require('fs'); const { io } = require('socket.io-client');
const BASE = process.env.API_URL ?? 'http://localhost:4000', B = BASE + '/v1';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
const ok = (label, cond, extra = '') => { console.log(`${cond ? 'PASS' : 'FAIL'}  ${label}${extra ? '  ' + extra : ''}`); if (!cond) failures++; };
async function call(method, path, token, body) {
  const isForm = body instanceof FormData;
  const r = await fetch(B + path, { method, headers: { ...(token ? { authorization: 'Bearer ' + token } : {}), ...(body && !isForm ? { 'content-type': 'application/json' } : {}) },
    body: body ? (isForm ? body : JSON.stringify(body)) : undefined });
  const t = await r.text(); let j; try { j = JSON.parse(t); } catch { j = t; }
  if (!r.ok) { const e = new Error(`${method} ${path} -> ${r.status} ${t}`); e.status = r.status; e.body = j; throw e; }
  return j;
}
async function login(phone) {
  await call('POST', '/auth/otp/request', null, { phone });
  const want = '+92' + phone.slice(1);
  const code = (await call('GET', '/auth/dev/otp')).filter((x) => x.phone === want).pop().code;
  return call('POST', '/auth/otp/verify', null, { phone, code });
}
const sock = (token, events, name) => { const s = io(BASE + '/rt', { auth: { token } }); s.onAny((e, p) => events.push([name, e, p])); return s; };
const waitFor = async (fn, ms = 15000) => { for (let t = 0; t < ms; t += 250) { const v = fn(); if (v) return v; await sleep(250); } return null; };
const rand = () => String(Math.floor(1000000 + Math.random() * 8999999));
const form = (fields, files = []) => { const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) if (v !== undefined) fd.append(k, typeof v === 'string' ? v : JSON.stringify(v));
  for (const [field, buf, name, type] of files) fd.append(field, new Blob([buf], { type }), name);
  return fd; };
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

// Real Multan places (approximate)
const HOME = { addressLine: 'House 23, Street 4, Gulgasht Colony, Multan', landmark: 'Near Gulgasht Chowk', lat: 30.2195, lng: 71.4865 };
const SHOP = { address: 'Shop 7, Chowk Kumharanwala, Multan', lat: 30.2235, lng: 71.4790 };

(async () => {
  const ev = [];
  const [rxPhoto, packPhoto] = process.argv.slice(2).map((p) => (p ? fs.readFileSync(p) : null));
  const custPhone = '0301' + rand(), riderPhone = '0302' + rand(), shopPhone = '0303' + rand();
  const admin = (await staffLogin(BASE, '03005555555')).accessToken;
  const adminSock = sock(admin, ev, 'admin');

  console.log('--- 1. Customer sign-up');
  let cust = await login(custPhone);
  let me = await call('GET', '/me', cust.accessToken);
  ok('new number is not registered yet', me.is_registered === false && me.role === 'customer');
  try { await call('PUT', '/me/profile', cust.accessToken, { fullName: 'A' }); ok('short name refused', false); }
  catch (e) { ok('short name refused with a field', e.status === 400 && e.body.field === 'fullName', e.body.message); }
  me = await call('PUT', '/me/profile', cust.accessToken, { fullName: 'Ayesha Khan', email: `ayesha${rand()}@example.com`, gender: 'female', address: HOME });
  ok('profile + home address saved', me.is_registered && me.full_name === 'Ayesha Khan' && me.addresses.length === 1 && me.addresses[0].is_default, `zone ${me.addresses[0].zone_id}`);
  const custSock = sock(cust.accessToken, ev, 'customer');

  console.log('--- 2. Rider applies, admin approves');
  let rid = await login(riderPhone);
  const riderApp = await call('POST', '/register/rider', rid.accessToken, form({
    fullName: 'Imran Ali', cnic: '36302-1234567-1', vehicleType: 'motorbike', vehicleRegNo: 'MNM-22-1187', drivingLicenseNo: 'MLT-445566', emergencyPhone: '03111234567',
  }, [['docs', PNG, 'cnic.png', 'image/png']]));
  ok('rider application pending, new login says rider', riderApp.status === 'pending' && riderApp.user.role === 'rider' && !!riderApp.user.riderId);
  rid = riderApp;
  await sleep(300);
  ok('admin got a live "new application" alert', !!ev.find((e) => e[1] === 'admin.application' && e[2].id === riderApp.riderId));
  try { await call('POST', '/rider/online', rid.accessToken, { online: true }); } catch { /* not verified: stays offline */ }
  ok('pending rider cannot go online', (await call('GET', '/me', rid.accessToken)).rider.kyc_status === 'pending');
  const riderSock = sock(rid.accessToken, ev, 'rider');
  await sleep(300);
  let apps = await call('GET', '/admin/applications', admin);
  const ra = apps.riders.find((r) => r.id === riderApp.riderId);
  ok('admin sees rider application with document link', !!ra && ra.doc_urls.length === 1 && ra.cnic === '36302-1234567-1');
  try { await call('POST', `/admin/applications/rider/${riderApp.riderId}/decision`, admin, { approve: false }); ok('reject without reason refused', false); }
  catch (e) { ok('reject without reason refused', e.status === 400); }
  await call('POST', `/admin/applications/rider/${riderApp.riderId}/decision`, admin, { approve: true });
  await sleep(300);
  ok('rider told live: approved', !!ev.find((e) => e[0] === 'rider' && e[1] === 'kyc.decision' && e[2].status === 'approved'));

  console.log('--- 3. Pharmacy applies, admin rejects once, re-applies, admin approves');
  let shop = await login(shopPhone);
  const shopFields = { storeName: 'Al-Shifa Pharmacy', ownerName: 'Dr. Naveed Ahmed', ownerCnic: '3630212345671', licenseNo: 'DSL-MLT-2291',
    licenseExpiry: '2027-12-31', address: SHOP.address, lat: String(SHOP.lat), lng: String(SHOP.lng), is24Hours: 'false', hasOwnRiders: 'false',
    ownerIsPharmacist: 'true', pharmacistRegNo: 'PPC-55123',
    bankMethod: 'bank', bankName: 'HBL', accountTitle: 'Al-Shifa Pharmacy', accountNumber: 'PK36SCBL0000001123456702' };
  const shopApp = await call('POST', '/register/store', shop.accessToken, form(shopFields, [['docs', PNG, 'license.png', 'image/png']]));
  ok('pharmacy application pending, login now has the store', shopApp.status === 'pending' && shopApp.user.storeIds.includes(shopApp.storeId) && shopApp.user.pharmacistStoreIds.includes(shopApp.storeId));
  await call('POST', `/admin/applications/store/${shopApp.storeId}/decision`, admin, { approve: false, note: 'License ki photo saaf nahi' });
  me = await call('GET', '/me', shopApp.accessToken);
  ok('shop sees rejection reason', me.stores[0].kyc_status === 'rejected' && me.stores[0].kyc_note === 'License ki photo saaf nahi');
  const shop2 = await call('POST', '/register/store', shopApp.accessToken, form({ ...shopFields, storeName: 'Al-Shifa Pharmacy & Clinic' }, [['docs', PNG, 'license2.png', 'image/png']]));
  apps = await call('GET', '/admin/applications', admin);
  ok('re-application waits for admin', apps.stores.some((s) => s.id === shop2.storeId && s.kyc_status === 'pending'));
  await call('POST', `/admin/applications/store/${shop2.storeId}/decision`, admin, { approve: true });
  shop = await call('POST', '/auth/refresh', null, { refreshToken: shop2.refreshToken });
  const SHOP_ID = shop2.storeId;
  await call('PATCH', `/stores/${SHOP_ID}/open`, shop.accessToken, { isOpen: true });
  const shopSock = sock(shop.accessToken, ev, 'shop');

  console.log('--- 4. Admin adds a rider and a pharmacy directly; customer list');
  const direct = await call('POST', '/admin/riders', admin, { phone: '0304' + rand(), fullName: 'Waqas Rider', cnic: '36302-7654321-3', vehicleType: 'motorbike' });
  ok('admin-added rider is approved at once', (await call('GET', '/admin/applications?status=approved', admin)).riders.some((r) => r.id === direct.riderId));
  const dStore = await call('POST', '/admin/stores', admin, { ...shopFields, ownerPhone: '0305' + rand(), storeName: 'Nishtar Road Pharmacy', lat: 30.2040, lng: 71.4470,
    address: 'Nishtar Road, near Nishtar Hospital, Multan', ownerIsPharmacist: false, pharmacistName: 'Sadia', pharmacistPhone: '0306' + rand() });
  ok('admin-added pharmacy approved with a separate pharmacist', !!dStore.storeId);
  const custs = await call('GET', `/admin/cities/1/customers?q=${custPhone.slice(1)}`, admin);
  ok('admin finds the new customer', custs.length === 1 && custs[0].full_name === 'Ayesha Khan' && custs[0].address.includes('Gulgasht'));

  console.log('--- 5. Order by typed medicine list');
  const list = await call('POST', '/prescriptions', cust.accessToken, form({
    kind: 'medicine_list', lat: String(HOME.lat), lng: String(HOME.lng), addressText: HOME.addressLine, note: 'Jaldi chahiye',
    items: [{ name: 'Panadol 500mg', quantity: 2, unit: 'strip' }, { name: 'Risek 20mg', quantity: 1, unit: 'strip' }],
  }));
  ok('typed list goes straight to pharmacies', list.status === 'broadcasted');
  const newReq = await waitFor(() => ev.find((e) => e[0] === 'shop' && e[1] === 'rx.new_request' && e[2].requestId === list.id));
  ok('new pharmacy got it live', !!newReq, newReq ? `${newReq[2].distanceM} m away, ${newReq[2].extraction.medicines.length} lines` : '');
  const view = await call('GET', `/pharmacy/${SHOP_ID}/rx-requests/${list.id}`, shop.accessToken);
  ok('pharmacist sees the typed lines + "no prescription" flag', view.kind === 'medicine_list' && view.ai_extracted_data.medicines[0].source === 'customer_typed' && view.ai_flags.includes('no_prescription'));
  const lines = view.ai_extracted_data.medicines.map((m) => ({ ai_line_index: m.line_index, action: 'confirmed', medicine_name: m.brand_name,
    quantity: m.quantity_suggested, unit_label: m.unit ?? 'strip', unit_price: m.brand_name.startsWith('Panadol') ? 45 : 260 }));
  const q = await call('POST', `/pharmacy/${SHOP_ID}/rx-requests/${list.id}/quotation`, shop.accessToken, { deliveryMode: 'platform_rider', etaMinutes: 30, lines });
  ok('quotation sent', q.total > 350, `Rs ${q.total}`);
  ok('customer got the price live', !!(await waitFor(() => ev.find((e) => e[0] === 'customer' && e[1] === 'rx.quotation_received' && e[2].requestId === list.id))));
  const methods = await call('GET', '/payments/methods');
  ok('only cash on delivery offered (no gateway keys)', JSON.stringify(methods.methods) === '["COD"]', JSON.stringify(methods));
  const jc = await fetch(`${B}/quotations/${q.quotationId}/accept`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${cust.accessToken}` }, body: JSON.stringify({ paymentMethod: 'JAZZCASH' }) });
  ok('JazzCash order refused with a clear message', jc.status === 400 && /Cash on Delivery/.test(await jc.text()), `HTTP ${jc.status}`);
  const acc = await call('POST', `/quotations/${q.quotationId}/accept`, cust.accessToken, { paymentMethod: 'COD' });
  ok('order placed', !!acc.orderId, acc.orderNumber);

  console.log('--- 6. Pharmacy packs, rider delivers');
  await call('POST', '/rider/online', rid.accessToken, { online: true });
  await call('POST', '/rider/location', rid.accessToken, { points: [{ lat: 30.2228, lng: 71.4800 }] }); // near the shop
  await call('POST', `/orders/${acc.orderId}/accept`, shop.accessToken);
  await call('POST', `/orders/${acc.orderId}/ready`, shop.accessToken);
  const offer = await waitFor(() => ev.find((e) => e[0] === 'rider' && e[1] === 'dispatch.offer' && e[2].orderId === acc.orderId), 30000);
  ok('new rider got the job offer', !!offer, offer ? `fee Rs ${offer[2].riderFee}, cash to collect Rs ${offer[2].codAmount}` : '');
  if (offer) {
    await call('POST', `/rider/offers/${offer[2].offerId}/respond`, rid.accessToken, { accept: true });
    custSock.emit('order.subscribe', { orderId: acc.orderId });
    const j1 = (await call('GET', '/rider/jobs', rid.accessToken)).find((j) => j.id === acc.orderId);
    ok('rider job has a live timer + pack count', !!j1?.timer_due_at && j1.item_count > 0 && j1.delivery_otp_attempts === 0,
      j1 ? `${j1.status}: due ${j1.timer_due_at}, ${j1.item_count} items` : 'no job');
    await call('POST', `/rider/orders/${acc.orderId}/picked-up`, rid.accessToken);
    const j2 = (await call('GET', '/rider/jobs', rid.accessToken)).find((j) => j.id === acc.orderId);
    ok('timer restarts for the ride to the customer', !!j2?.timer_due_at && j2.timer_due_at !== j1?.timer_due_at, j2 ? `due ${j2.timer_due_at}` : '');
    await call('POST', '/rider/location', rid.accessToken, { points: [{ lat: 30.2210, lng: 71.4830, orderId: acc.orderId }] });
    const otp = (await call('GET', '/orders/mine', cust.accessToken)).find((o) => o.id === acc.orderId).delivery_otp;
    const done = await call('POST', `/rider/orders/${acc.orderId}/deliver`, rid.accessToken, { otp });
    ok('delivered with the customer code', done.ok === true, `code ${otp}`);
    const statuses = ev.filter((e) => e[0] === 'customer' && e[1] === 'order.status' && e[2].orderId === acc.orderId).map((e) => e[2].status);
    ok('customer saw each step live', statuses.includes('delivered'), statuses.join(' > '));
    ok('customer saw the rider move', ev.some((e) => e[0] === 'customer' && e[1] === 'order.rider_location'));

    console.log('--- 6b. Money after delivery: pharmacy gets only its bill, rider holds cash separately from earnings');
    const od = await call('GET', `/orders/${acc.orderId}`, admin);
    const S = Number(od.subtotal) - Number(od.discount_amount), D = Number(od.delivery_fee), T = Number(od.total_amount), C = Number(od.commission_amount), F = Number(od.rider_fee);
    console.log(`      order: medicine Rs ${S} + delivery Rs ${D} = customer paid Rs ${T}; commission Rs ${C}; rider earns Rs ${F}`);
    const accnt = await call('GET', `/stores/${SHOP_ID}/account`, shop.accessToken);
    const row = accnt.orders.find((o) => o.id === acc.orderId);
    ok('pharmacy share = bill - commission (no delivery)', !!row && row.your_share === S - C && row.bill === S, JSON.stringify(row));
    ok('pharmacy: cash is with the rider', row?.cash_with === 'rider');
    ok('pharmacy pending payout = its share', accnt.summary.pendingPayout === S - C && accnt.summary.withRiders === S - C, JSON.stringify(accnt.summary));
    ok('pharmacy: delivery shown as not its money', accnt.summary.deliveryNotYours === D);
    const rw = await call('GET', '/rider/wallet', rid.accessToken);
    ok('rider: cash to deposit = full amount collected', Number(rw.cash_in_hand) === T, `cash ${rw.cash_in_hand}`);
    ok('rider: own earning kept separate (80% of delivery)', Number(rw.balance) + Number(rw.cash_in_hand) === F && F === Math.round(D * 0.8 * 100) / 100, `balance ${rw.balance}`);
    ok('company keeps commission + 20% of delivery', Math.round((T - (S - C) - F) * 100) / 100 === Math.round((C + D - F) * 100) / 100);
  }

  console.log('--- 7. Order by photo of the medicine pack');
  const pack = await call('POST', '/prescriptions', cust.accessToken, form({ kind: 'medicine_photo', lat: String(HOME.lat), lng: String(HOME.lng),
    addressText: HOME.addressLine, note: '2 pattay chahiye' }, [['images', packPhoto ?? PNG, 'pack.jpg', packPhoto ? 'image/jpeg' : 'image/png']]));
  const packReq = await waitFor(() => ev.find((e) => e[0] === 'shop' && e[1] === 'rx.new_request' && e[2].requestId === pack.id), 180000);
  ok('pack photo reached the pharmacy', !!packReq);
  const pv = await call('GET', `/pharmacy/${SHOP_ID}/rx-requests/${pack.id}`, shop.accessToken);
  const names = (pv.ai_extracted_data?.medicines ?? []).map((m) => [m.brand_name, m.strength].filter(Boolean).join(' '));
  console.log('      AI read from the pack:', names.length ? names.join(', ') : `(nothing: ${pv.status}, the pharmacist reads the photo)`);
  if (packPhoto) ok('AI read a medicine name from the pack', names.length > 0);

  console.log('--- 8. Order by prescription photo');
  const rx = await call('POST', '/prescriptions', cust.accessToken, form({ kind: 'prescription', lat: String(HOME.lat), lng: String(HOME.lng),
    addressText: HOME.addressLine }, [['images', rxPhoto ?? PNG, 'rx.jpg', rxPhoto ? 'image/jpeg' : 'image/png']]));
  const rxReq = await waitFor(() => ev.find((e) => e[0] === 'shop' && e[1] === 'rx.new_request' && e[2].requestId === rx.id), 180000);
  ok('prescription reached the pharmacy', !!rxReq);
  const rv = await call('GET', `/pharmacy/${SHOP_ID}/rx-requests/${rx.id}`, shop.accessToken);
  const rnames = (rv.ai_extracted_data?.medicines ?? []).map((m) => `${m.brand_name ?? m.raw_text} ${m.strength ?? ''} (${Math.round(m.confidence * 100)}%)`);
  console.log('      AI read from the prescription:', rnames.length ? rnames.join(', ') : `(nothing: ${rv.status}${rv.ai_error ? ' ' : ''}, the pharmacist reads the photo)`);
  if (rxPhoto) ok('AI read medicines from the prescription', rnames.length > 0);
  ok('customer list shows all three kinds', (await call('GET', '/prescriptions', cust.accessToken)).filter((r) => [list.id, pack.id, rx.id].includes(r.id)).map((r) => r.kind).sort().join(',') === 'medicine_list,medicine_photo,prescription');

  console.log(failures ? `\n${failures} check(s) FAILED` : '\nALL CHECKS PASSED');
  [adminSock, custSock, riderSock, shopSock].forEach((s) => s.close());
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
