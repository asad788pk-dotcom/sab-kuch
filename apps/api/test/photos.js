// Photos in every conversation, product photos and the printable bill.
//   1. A customer books a plumber with a photo of the leaking tap: providers offered the job see the photo
//      (read only), the one who takes it can answer with a photo; other providers can't read it.
//   2. A customer asks a shop a question with a picture and an internet link before ordering; the shop's
//      inbox shows it with only the customer's first name, and the shop answers.
//   3. Order chat with a photo, and the printable bill (customer sees the shop's code name, the shop its own).
//   4. A shop uploads a product photo; anyone can see it; bad files and bad links are refused.
//   5. Photo in the pharmacy prescription chat.
// Needs the API running with DEV_OTP_INBOX=true and DEMO_DATA=true (local-test setup). Usage: node test/photos.js
const { readFileSync } = require('fs');
const { join } = require('path');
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
  try { await call('POST', '/auth/otp/request', null, { phone }); }
  catch (e) { if (e.status !== 429) throw e; await sleep((Number(e.body?.retryAfterSec) || 60) * 1000 + 500); await call('POST', '/auth/otp/request', null, { phone }); }
  const want = '+92' + phone.slice(1);
  const code = (await call('GET', '/auth/dev/otp')).filter((x) => x.phone === want).pop().code;
  return (await call('POST', '/auth/otp/verify', null, { phone, code })).accessToken;
}
const rand = () => String(Math.floor(1000000 + Math.random() * 8999999));
const JPG = readFileSync(join(__dirname, '../../../scripts/local-test/rx-sample.jpg'));
const photoForm = (fields, file = JPG, type = 'image/jpeg') => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.append(k, v);
  if (file) fd.append('photo', new Blob([file], { type }), 'photo.jpg');
  return fd;
};
const fetchUrl = (u) => fetch(u.startsWith('/') ? BASE + u : u);
const COS = 'aaaaaaaa-0000-0000-0000-000000000041', PH = 'aaaaaaaa-0000-0000-0000-000000000001';
const PLUMBER = 'aaaaaaaa-0000-0000-0000-000000000031', ELECTRIC = 'aaaaaaaa-0000-0000-0000-000000000032', BIKE = 'aaaaaaaa-0000-0000-0000-000000000033';
const AT = { lat: 30.207, lng: 71.474 };

(async () => {
  const cust = await login('0301' + rand());
  await call('PUT', '/me/profile', cust, { fullName: 'Photo Tester Khan' });
  const other = await login('0301' + rand());
  const plumber = await login('03000000031'), electric = await login('03000000032'), bike = await login('03000000033');
  const cos = await login('03000000041'), pharm = await login('03002222222');

  console.log('--- 1. Plumber job with a photo of the problem');
  const day = new Date(Date.now() + 5 * 3600_000).toISOString().slice(0, 10);
  const bk = await call('POST', '/bookings', cust, { typeSlug: 'home-services', addressText: 'House 9, Gulgasht Colony, Multan', ...AT,
    preferredDate: day, timeSlot: 'asap', description: 'Kitchen ka nalka tapak raha hai' });
  const m1 = await call('POST', `/chat/booking/${bk.id}`, cust, photoForm({ body: 'Yeh dekhein, yahan se pani aa raha hai' }));
  ok('customer sends a photo with the job', !!m1.image_url && m1.sender === 'customer');
  const img = await fetchUrl(m1.image_url);
  ok('photo opens by its signed link', img.status === 200 && /image\/jpeg/.test(img.headers.get('content-type') ?? ''));
  const bad = await fetchUrl(m1.image_url.replace(/sig=[^&]+/, 'sig=xyz'));
  ok('photo link without the right signature is refused', bad.status === 403);
  const offered = await call('GET', `/partner/${PLUMBER}/chat/booking/${bk.id}`, plumber);
  ok('offered provider sees the photo before taking the job', offered.messages.length === 1 && !!offered.messages[0].image_url && offered.thread.canSend === false);
  ok('provider sees only the first name', offered.thread.title === 'Photo');
  try { await call('POST', `/partner/${PLUMBER}/chat/booking/${bk.id}`, plumber, photoForm({ body: 'aa raha hoon' }, null)); ok('cannot answer before taking the job', false); }
  catch (e) { ok('cannot answer before taking the job', e.status === 403); }
  try { await call('GET', `/partner/${BIKE}/chat/booking/${bk.id}`, bike); ok('a bike workshop (not offered) cannot read it', false); }
  catch (e) { ok('a bike workshop (not offered) cannot read it', e.status === 403); }
  try { await call('GET', `/chat/booking/${bk.id}`, other); ok('another customer cannot read it', false); }
  catch (e) { ok('another customer cannot read it', e.status === 404); }
  try { await call('GET', `/partner/${PLUMBER}/chat/booking/${bk.id}`, electric); ok('a provider cannot use another shop id', false); }
  catch (e) { ok('a provider cannot use another shop id', e.status === 403); }
  await call('POST', `/provider/${PLUMBER}/bookings/${bk.id}/accept`, plumber, { visitFee: 300 });
  const ans = await call('POST', `/partner/${PLUMBER}/chat/booking/${bk.id}`, plumber, photoForm({ body: 'Yeh washer badalna hoga', link: 'https://example.com/washer' }));
  ok('provider answers with a photo and a link after taking the job', !!ans.image_url && ans.link_url === 'https://example.com/washer');
  const cv = await call('GET', `/chat/booking/${bk.id}`, cust);
  ok('customer sees both messages, provider as a code name', cv.messages.length === 2 && /#[0-9A-F]{4}$/.test(cv.thread.title), cv.thread.title);
  try { await call('GET', `/partner/${ELECTRIC}/chat/booking/${bk.id}`, electric); ok('once taken, other providers lose access', false); }
  catch (e) { ok('once taken, other providers lose access', e.status === 403); }
  try { await call('POST', `/chat/booking/${bk.id}`, cust, photoForm({ link: 'javascript:alert(1)' }, null)); ok('bad link refused', false); }
  catch (e) { ok('bad link refused', e.status === 400); }
  try { await call('POST', `/chat/booking/${bk.id}`, cust, photoForm({ body: 'x' }, Buffer.from('<svg onload=alert(1)>'), 'image/png')); ok('a fake picture is refused', false); }
  catch (e) { ok('a fake picture is refused', e.status === 400); }
  const bl = await call('GET', `/bills/booking/${bk.id}/link`, cust);
  const bp = await fetchUrl(bl.url);
  const bhtml = await bp.text();
  ok('job bill opens for the customer with the code name', bp.status === 200 && /Kaam ka bill/.test(bhtml) && /#[0-9A-F]{4}/.test(bhtml) && !/Akram/.test(bhtml));

  console.log('--- 2. Question to a shop with a picture from the internet, before ordering');
  const empty = await call('GET', `/chat/shop/${COS}`, cust);
  ok('no question yet: empty thread with the shop code name', empty.messages.length === 0 && /#[0-9A-F]{4}$/.test(empty.thread.title));
  await call('POST', `/chat/shop/${COS}`, cust, photoForm({ body: 'Yeh lipstick aap ke paas hai?', link: 'https://shop.example.pk/lipstick-red' }));
  const inbox = await call('GET', `/partner/${COS}/chats`, cos);
  const q = inbox.find((x) => x.topic === 'shop' && x.customer_name === 'Photo');
  ok('shop inbox shows the question, first name only, unread 1', !!q && q.unread === 1 && q.last_is_photo, JSON.stringify(q ?? {}).slice(0, 120));
  ok('inbox carries no customer id or phone', !JSON.stringify(inbox).includes('+92') && !('customer_id' in (q ?? {})));
  const sv = await call('GET', `/partner/${COS}/chat/shop/${q.id}`, cos);
  ok('shop reads the picture and link', sv.messages[0].link_url === 'https://shop.example.pk/lipstick-red' && !!sv.messages[0].image_url);
  await call('POST', `/partner/${COS}/chat/shop/${q.id}`, cos, photoForm({ body: 'Ji haan, yeh rang hai. Rs 850' }));
  const again = await call('GET', `/partner/${COS}/chats`, cos);
  ok('read marks clear the unread count', again.find((x) => x.id === q.id)?.unread === 0);
  try { await call('GET', `/partner/${PH}/chat/shop/${q.id}`, pharm); ok('another shop cannot open the question', false); }
  catch (e) { ok('another shop cannot open the question', e.status === 404); }

  console.log('--- 3. Order chat with a photo, and the printable bill');
  await call('PATCH', `/stores/${COS}/open`, cos, { isOpen: true });
  const lip = (await call('GET', `/stores/${COS}/products?q=Lipstick`))[0].variants[0];
  await call('PUT', `/carts/${COS}/items`, cust, { variantId: lip.id, quantity: 2 });
  const order = await call('POST', '/orders/checkout', cust, { storeId: COS, addressText: 'House 9, Gulgasht Colony, Multan', ...AT, paymentMethod: 'COD' });
  const oid = order.id ?? order.orderId;
  await call('POST', `/chat/order/${oid}`, cust, photoForm({ body: 'Isi rang ka chahiye' }));
  const so = await call('GET', `/partner/${COS}/chat/order/${oid}`, cos);
  ok('shop sees the order photo', so.messages.length === 1 && !!so.messages[0].image_url && so.thread.subtitle?.startsWith('MUL-'));
  try { await call('GET', `/partner/${PH}/chat/order/${oid}`, pharm); ok('other shop cannot read the order chat', false); }
  catch (e) { ok('other shop cannot read the order chat', e.status === 403); }
  const cl = await call('GET', `/bills/order/${oid}/link`, cust);
  const ch = await (await fetchUrl(cl.url)).text();
  ok('customer bill: items, total, code name, no real shop name', /Lipstick/.test(ch) && /Kul raqam/.test(ch) && /#[0-9A-F]{4}/.test(ch) && !/Hina|Beauty Store/i.test(ch));
  const sl = await call('GET', `/bills/order/${oid}/link`, cos);
  const sp = await fetchUrl(sl.url);
  const sh = await sp.text();
  ok('shop bill: own name, customer first name only', sp.status === 200 && /Photo/.test(sh) && !/Tester Khan/.test(sh) && !/\+92/.test(sh));
  ok('bill page allows only its Print script', /script-src 'sha256-/.test(sp.headers.get('content-security-policy') ?? ''));
  const tampered = await fetchUrl(sl.url.replace('v=store', 'v=office'));
  ok('changing the bill link is refused', tampered.status === 403);
  try { await call('GET', `/bills/order/${oid}/link`, other); ok('a stranger cannot get the bill', false); }
  catch (e) { ok('a stranger cannot get the bill', e.status === 403); }

  console.log('--- 4. Product photo from the shop');
  const up = await call('POST', `/my/businesses/${COS}/product-photos`, cos, photoForm({}));
  ok('shop uploads a product photo', /\/v1\/pub\/products\//.test(up.url));
  const pub = await fetchUrl(up.url);
  ok('product photo opens without login', pub.status === 200 && /image\//.test(pub.headers.get('content-type') ?? ''));
  const mine = await call('GET', `/my/businesses/${COS}/products?q=Lipstick`, cos);
  const pr = mine.products[0];
  const saved = await call('PATCH', `/my/products/${pr.id}`, cos, { imageUrls: [up.url, 'https://images.example.com/lip.jpg'] });
  ok('photo + internet picture saved on the product', saved.image_urls.length === 2);
  const shown = (await call('GET', `/stores/${COS}/products?q=Lipstick`))[0];
  ok('customer list shows the photo', shown.image_urls[0] === up.url);
  try { await call('PATCH', `/my/products/${pr.id}`, cos, { imageUrls: ['javascript:alert(1)'] }); ok('bad picture link refused', false); }
  catch (e) { ok('bad picture link refused', e.status === 400); }
  try { await call('POST', `/my/businesses/${COS}/product-photos`, pharm, photoForm({})); ok('another shop cannot upload here', false); }
  catch (e) { ok('another shop cannot upload here', e.status === 403); }
  const priv = await fetch(BASE + '/v1/pub/' + m1.image_url.split('/v1/files/')[1].split('?')[0]);
  ok('chat photos are never public', priv.status === 404);

  console.log('--- 5. Photo in the prescription chat');
  const fd = new FormData();
  for (const [k, v] of Object.entries({ kind: 'medicine_list', lat: String(AT.lat), lng: String(AT.lng), addressText: 'House 9, Gulgasht Colony, Multan',
    items: JSON.stringify([{ name: 'Panadol', quantity: 1, unit: 'strip' }]) })) fd.append(k, v);
  const rx = await call('POST', '/prescriptions', cust, fd);
  await call('POST', `/pharmacy/${PH}/rx-requests/${rx.id}/accept`, pharm);
  const rm = await call('POST', `/prescriptions/${rx.id}/chat/${PH}`, cust, photoForm({ body: 'Purani dabbi ki tasveer' }));
  ok('customer sends a photo in the prescription chat', !!rm.image_url);
  const pv = await call('GET', `/pharmacy/${PH}/rx-requests/${rx.id}/chat`, pharm);
  ok('pharmacy sees it', pv.some((m) => m.image_url));

  console.log(failures ? `\n${failures} FAILED` : '\nALL PASSED');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
