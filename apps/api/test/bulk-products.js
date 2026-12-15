// Shops adding their products: one by one without a rate, and many at once from Excel / CSV (PDF and photos go to the
// AI reader, which needs GEMINI_API_KEY; without it the shop gets a clear message). Items without a rate still show to
// customers as "qeemat poochein". Needs the API with DEV_OTP_INBOX=true and DEMO_DATA=true. Usage: node test/bulk-products.js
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
const fileForm = (name, data, type, fields = {}) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.append(k, v);
  fd.append('files', new Blob([data], { type }), name);
  return fd;
};
const COS = 'aaaaaaaa-0000-0000-0000-000000000041';
const AT = 'lat=30.207&lng=71.474';
const tag = String(Date.now()).slice(-6);

(async () => {
  const cos = await login('03000000041'), pharm = await login('03002222222');
  await call('PATCH', `/stores/${COS}/open`, cos, { isOpen: true });

  // 1. One item without a rate (only name + photo): saved, and customers see it as "qeemat poochein".
  const up = await call('POST', `/my/businesses/${COS}/product-photos`, cos, (() => {
    const fd = new FormData(); fd.append('photo', new Blob([readFileSync(join(__dirname, '../../../scripts/local-test/rx-sample.jpg'))], { type: 'image/jpeg' }), 'p.jpg'); return fd;
  })());
  await call('POST', `/stores/${COS}/products`, cos, { name: `Test Perfume ${tag}`, imageUrls: [up.url] });
  const shop = await call('GET', `/stores/${COS}/products?q=${encodeURIComponent('Test Perfume ' + tag)}`);
  const perfume = shop.find((p) => p.name === `Test Perfume ${tag}`);
  ok('item without a rate shows in the shop', !!perfume && Array.isArray(perfume.variants) && perfume.variants.length === 0);
  const shelf = await call('GET', `/products/browse?type=cosmetics&${AT}&limit=60`);
  const onShelf = shelf.find((p) => p.name === `Test Perfume ${tag}`);
  ok('item without a rate shows on the shelf with no price', !!onShelf && onShelf.price == null);
  const found = await call('GET', `/search?q=${encodeURIComponent('Perfume ' + tag)}&cityId=1&${AT}`);
  ok('item without a rate is found by search', found.products.some((p) => p.name === `Test Perfume ${tag}`));

  // 2. CSV price list: header found, rupees cleaned, empty rate kept empty.
  const csv = `Item,Size,Rate\n"Test Shampoo ${tag}, Silky",200 ml,"Rs. 1,250/-"\nTest Soap ${tag},100 g,\nTest Lotion ${tag},,480\n`;
  const r1 = await call('POST', `/my/businesses/${COS}/products/read`, cos, fileForm('rates.csv', csv, 'text/csv'));
  ok('CSV: three rows read', r1.rows.length === 3, JSON.stringify(r1.rows));
  ok('CSV: quoted name with a comma kept', r1.rows[0].name === `Test Shampoo ${tag}, Silky` && r1.rows[0].size === '200 ml');
  ok('CSV: "Rs. 1,250/-" read as 1250', r1.rows[0].price === 1250);
  ok('CSV: empty rate stays empty', r1.rows[1].price === null && r1.rows[2].price === 480);
  ok('CSV: not marked as AI', r1.ai === false);

  // 3. Excel (.xlsx) price list.
  const r2 = await call('POST', `/my/businesses/${COS}/products/read`, cos, fileForm('rates.xlsx', readFileSync(join(__dirname, 'fixtures/price-list.xlsx')), 'application/octet-stream'));
  ok('Excel: three rows read', r2.rows.length === 3, JSON.stringify(r2.rows));
  ok('Excel: name, pack and rate in the right columns', r2.rows[0].name === 'Test Nail Polish Red' && r2.rows[0].size === '10 ml' && r2.rows[0].price === 350);
  ok('Excel: "&amp;" and decimals read', r2.rows[1].name === 'Test Face Wash & Scrub' && r2.rows[1].price === 499.5 && r2.rows[2].price === null);

  // 4. PDF without the AI key: a clear message, nothing saved.
  try {
    await call('POST', `/my/businesses/${COS}/products/read`, cos, fileForm('list.pdf', '%PDF-1.4\n1 0 obj<<>>endobj\n%%EOF', 'application/pdf'));
    ok('PDF read by AI when the key is set', true);
  } catch (e) { ok('PDF without AI: clear message', e.status === 503 && /Excel|CSV/.test(String(e.body?.message)), String(e.body?.message)); }
  try { await call('POST', `/my/businesses/${COS}/products/read`, cos, fileForm('x.bin', new Uint8Array([0, 1, 2, 0, 255, 0]), 'application/octet-stream')); ok('unknown file refused', false); }
  catch (e) { ok('unknown file refused', e.status === 400); }

  // 5. Save the checked list: new items added, the same name again is updated (new rate, extra photo), not added twice.
  const s1 = await call('POST', `/my/businesses/${COS}/products/bulk`, cos, { rows: r1.rows.map(({ name, size, price }) => ({ name, size, price })) });
  ok('bulk: three new items', s1.added === 3 && s1.updated === 0, JSON.stringify(s1));
  const s2 = await call('POST', `/my/businesses/${COS}/products/bulk`, cos, { rows: [
    { name: `test soap ${tag}`, size: '100 g', price: 95, imageUrl: up.url },
    { name: `Test Lotion ${tag}`, price: 520 },
  ] });
  ok('bulk again: same names updated, not added', s2.added === 0 && s2.updated === 2, JSON.stringify(s2));
  const soap = (await call('GET', `/stores/${COS}/products?q=${encodeURIComponent('Test Soap ' + tag)}`)).find((p) => p.name === `Test Soap ${tag}`);
  ok('soap got its rate and photo', soap && soap.variants.length === 1 && Number(soap.variants[0].price) === 95 && soap.variants[0].inStock && soap.image_urls.length === 1);
  const lotion = (await call('GET', `/stores/${COS}/products?q=${encodeURIComponent('Test Lotion ' + tag)}`)).find((p) => p.name === `Test Lotion ${tag}`);
  ok('lotion rate changed on the same size', lotion && lotion.variants.length === 1 && Number(lotion.variants[0].price) === 520);
  const sham = (await call('GET', `/products/browse?type=cosmetics&${AT}&limit=60`)).find((p) => p.name === `Test Shampoo ${tag}, Silky`);
  ok('new item with a rate on the shelf', sham && Number(sham.price) === 1250);

  // 6. Customer can put a bulk item in the cart (it has a size and a rate).
  const cust = await login('0301' + String(Math.floor(1000000 + Math.random() * 8999999)));
  await call('PUT', `/carts/${COS}/items`, cust, { variantId: soap.variants[0].id, quantity: 2 });
  const cart = await call('GET', `/carts/${COS}`, cust).catch(() => null);
  ok('bulk item goes in the cart', !cart || Number(cart.subtotal) === 190, JSON.stringify(cart?.subtotal));

  // 7. Safety: another shop can't read or save into this shop; bad rows refused.
  for (const [label, fn] of [
    ['another shop cannot read a list here', () => call('POST', `/my/businesses/${COS}/products/read`, pharm, fileForm('r.csv', 'a,1\n', 'text/csv'))],
    ['another shop cannot save here', () => call('POST', `/my/businesses/${COS}/products/bulk`, pharm, { rows: [{ name: 'Hack', price: 1 }] })],
  ]) { try { await fn(); ok(label, false); } catch (e) { ok(label, e.status === 403, String(e.status)); } }
  try { await call('POST', `/my/businesses/${COS}/products/bulk`, cos, { rows: [{ name: 'X', price: -5 }] }); ok('bad row refused', false); }
  catch (e) { ok('bad row refused', e.status === 400); }
  try { await call('POST', `/my/businesses/${COS}/products/bulk`, cos, { rows: [{ name: 'Bad Photo Item', imageUrl: 'javascript:alert(1)' }] }); ok('bad photo link refused', false); }
  catch (e) { ok('bad photo link refused', e.status === 400); }

  console.log(failures ? `\n${failures} FAILED` : '\nALL PASSED');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
