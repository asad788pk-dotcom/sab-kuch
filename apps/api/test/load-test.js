// Load test (Dec 17): many people using SAB KUCH at the same moment, to see how many one server takes.
//
// Run it ONLY against a test server (your PC test or a fresh rented server before real customers):
// it places real test orders (typed medicine lists) that pharmacies then see, so reset the data afterwards.
//
// The API must run in test mode with password login (APP_LOGIN=password, TEST_APP_PASSWORD set, DEMO_DATA=true)
// and, because every fake user comes from this one computer, with the per-address limits raised for the test:
//   RATE_LIMIT_PER_MIN=100000  APP_LOGIN_PER_IP_10MIN=100000
// (put them back afterwards; real customers each have their own address).
//
// Usage:  node test/load-test.js [steps] [seconds per step]
//   steps   = how many people at once, one level after the other (default 25,50,100,200)
//   seconds = how long each level runs (default 30)
// Env: API_URL (default http://localhost:4000), TEST_PASSWORD (default 786786), ORDER_EVERY (default 8:
//   each person sends a medicine list on about 1 of every 8 rounds; 0 = never order, only browse).
const { io } = require('socket.io-client');
const BASE = process.env.API_URL ?? 'http://localhost:4000', B = BASE + '/v1';
const PASSWORD = process.env.TEST_PASSWORD ?? '786786';
const ORDER_EVERY = Number(process.env.ORDER_EVERY ?? 8);
const STEPS = (process.argv[2] ?? '25,50,100,200').split(',').map(Number).filter((n) => n > 0);
const SECONDS = Number(process.argv[3] ?? 30);
// Test accounts come from the test server itself (GET /v1/test/accounts), so every test number is used.
let CUSTOMERS = [], PHARMACIES = [], EVERYONE = [];
// Real Multan spots near the demo pharmacies
const SPOTS = [{ lat: 30.2195, lng: 71.4865 }, { lat: 30.207, lng: 71.474 }, { lat: 30.1980, lng: 71.4700 }, { lat: 30.2350, lng: 71.5000 }];
const SEARCH = ['pan', 'risek', 'augmentin', 'brufen', 'arinac', 'calpol', 'flagyl', 'ponstan'];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const pick = (a) => a[Math.floor(Math.random() * a.length)];

// ---- timing per kind of request ----
let stats = new Map();
function record(name, ms, ok) {
  let s = stats.get(name); if (!s) stats.set(name, s = { times: [], errors: 0 });
  s.times.push(ms); if (!ok) s.errors++;
}
async function call(name, method, path, token, body) {
  const t0 = performance.now(); let ok = false, out = null;
  try {
    const isForm = body instanceof FormData;
    const r = await fetch(B + path, { method, signal: AbortSignal.timeout(30_000),
      headers: { ...(token ? { authorization: 'Bearer ' + token } : {}), ...(body && !isForm ? { 'content-type': 'application/json' } : {}) },
      body: body ? (isForm ? body : JSON.stringify(body)) : undefined });
    const t = await r.text(); try { out = JSON.parse(t); } catch { out = t; }
    ok = r.ok;
    if (!ok && process.env.VERBOSE) console.log(`  ${name}: ${r.status} ${t.slice(0, 120)}`);
  } catch (e) { if (process.env.VERBOSE) console.log(`  ${name}: ${e.message}`); }
  record(name, performance.now() - t0, ok);
  return ok ? out : null;
}
const pct = (sorted, p) => sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))] : 0;

async function login(phone) {
  const r = await call('login (password)', 'POST', '/auth/password/login', null, { phone, password: PASSWORD });
  if (!r?.accessToken) throw new Error(`Login failed for ${phone}. Is the API in test mode with password login and TEST_APP_PASSWORD=${PASSWORD}?`);
  const claims = JSON.parse(Buffer.from(r.accessToken.split('.')[1], 'base64url').toString());
  return { phone, token: r.accessToken, storeId: (claims.pharmacistStoreIds ?? claims.storeIds ?? [])[0] };
}

// One customer's round: what the app does when someone opens it, looks around and sometimes orders.
async function customerRound(acc, round) {
  const at = pick(SPOTS);
  await call('home: services list', 'GET', '/cities/1/verticals', null);
  const stores = await call('nearby pharmacies', 'GET', `/stores/nearby?lat=${at.lat}&lng=${at.lng}&vertical=pharmacy`, null);
  const store = Array.isArray(stores) && stores.length ? pick(stores) : null;
  if (store) await call('search medicine in a shop', 'GET', `/stores/${store.id}/products?q=${pick(SEARCH)}`, null);
  await call('my requests', 'GET', '/prescriptions', acc.token);
  await call('my orders', 'GET', '/orders/mine', acc.token);
  if (ORDER_EVERY > 0 && round % ORDER_EVERY === ORDER_EVERY - 1) {
    const fd = new FormData();
    for (const [k, v] of Object.entries({ kind: 'medicine_list', lat: String(at.lat), lng: String(at.lng), addressText: 'Load test, Multan', note: 'load test' })) fd.append(k, v);
    fd.append('items', JSON.stringify([{ name: 'Panadol 500mg', quantity: 1, unit: 'strip' }, { name: 'Risek 20mg', quantity: 1, unit: 'strip' }]));
    await call('send medicine list (order)', 'POST', '/prescriptions', acc.token, fd);
  }
}
// A pharmacy panel refreshing its inbox and opening the newest request (the screen with medicine suggestions).
async function pharmacyRound(acc) {
  const list = await call('pharmacy: inbox', 'GET', `/pharmacy/${acc.storeId}/rx-requests?status=all`, acc.token);
  if (Array.isArray(list) && list.length) await call('pharmacy: open a request', 'GET', `/pharmacy/${acc.storeId}/rx-requests/${list[0].id}`, acc.token);
}

async function runLevel(people, customers, pharmacies) {
  stats = new Map();
  const sockets = [];
  // Each person keeps the live connection open, as the apps do.
  for (let i = 0; i < people; i++) {
    const acc = i % 5 === 4 ? pharmacies[i % pharmacies.length] : customers[i % customers.length];
    sockets.push(io(BASE + '/rt', { auth: { token: acc.token }, transports: ['websocket'], reconnection: false }));
  }
  await sleep(1500);
  const liveSockets = sockets.filter((s) => s.connected).length;
  const end = Date.now() + SECONDS * 1000;
  const workers = Array.from({ length: people }, async (_, i) => {
    const isShop = i % 5 === 4; // about 1 in 5 is a pharmacy panel
    const acc = isShop ? pharmacies[i % pharmacies.length] : customers[i % customers.length];
    await sleep(Math.random() * 2000); // people don't all press at the same millisecond
    for (let round = 0; Date.now() < end; round++) {
      if (isShop) await pharmacyRound(acc); else await customerRound(acc, round);
      await sleep(1000 + Math.random() * 2000); // a person reads the screen for 1-3 s
    }
  });
  const t0 = Date.now();
  await Promise.all(workers);
  const secs = (Date.now() - t0) / 1000;
  sockets.forEach((s) => s.close());

  let all = 0, errs = 0, worstP95 = 0;
  console.log(`\n=== ${people} people at once, ${Math.round(secs)} s  (live connections open: ${liveSockets}/${people})`);
  console.log('request'.padEnd(30), 'count'.padStart(6), 'errors'.padStart(7), 'median'.padStart(8), 'p95'.padStart(8), 'slowest'.padStart(9));
  for (const [name, s] of stats) {
    const t = [...s.times].sort((a, b) => a - b); all += t.length; errs += s.errors;
    const p95 = pct(t, 0.95); if (name !== 'login (password)') worstP95 = Math.max(worstP95, p95);
    console.log(name.padEnd(30), String(t.length).padStart(6), String(s.errors).padStart(7),
      `${Math.round(pct(t, 0.5))}ms`.padStart(8), `${Math.round(p95)}ms`.padStart(8), `${Math.round(t[t.length - 1])}ms`.padStart(9));
  }
  const errPct = all ? (errs / all) * 100 : 100;
  const good = errPct < 1 && worstP95 < 1000 && liveSockets === people;
  console.log(`total ${all} requests, ${(all / secs).toFixed(1)} per second, errors ${errPct.toFixed(1)}%, slowest p95 ${Math.round(worstP95)}ms`);
  console.log(good ? `RESULT OK      ${people} people: fast enough  (ٹھیک ہے)` : `RESULT SLOW    ${people} people: too slow or errors  (سست یا غلطیاں)`);
  return { people, good, errPct, worstP95, rps: all / secs, liveSockets };
}

(async () => {
  console.log(`SAB KUCH load test on ${BASE}: levels ${STEPS.join(', ')} people, ${SECONDS} s each`);
  const health = await fetch(B + '/health').then((r) => r.json()).catch(() => null);
  if (!health) { console.error('API not reachable at ' + BASE); process.exit(2); }
  if (health.testServer === false) { console.error('This API is not in test mode. Run the load test only on a test server.'); process.exit(2); }

  const list = (await fetch(B + '/test/accounts').then((r) => r.json())).accounts ?? [];
  EVERYONE = [...new Set(list.map((a) => a.phone))];
  CUSTOMERS = [...new Set(list.filter((a) => a.role === 'customer').map((a) => a.phone))];
  PHARMACIES = [...new Set(list.filter((a) => a.role === 'vendor' && a.typeSlug === 'pharmacy').map((a) => a.phone))];
  if (!CUSTOMERS.length || !PHARMACIES.length) { console.error('No test customers or pharmacies on this server (DEMO_DATA=true?)'); process.exit(2); }

  // Login burst: every test account opens the app at the same moment, once each (password checking is
  // deliberately slow work, so this shows how many logins a second the server can check).
  // One account logging in many times at once would trip the wrong-password lock, so each logs in once.
  stats = new Map();
  const burst = EVERYONE.length;
  const t0 = Date.now();
  await Promise.all(EVERYONE.map((p) => login(p).catch(() => null)));
  const lt = [...(stats.get('login (password)')?.times ?? [])].sort((a, b) => a - b);
  const took = (Date.now() - t0) / 1000;
  console.log(`\n=== ${burst} logins at the same moment: all done in ${took.toFixed(1)} s (about ${Math.round(burst / took)} logins a second), ` +
    `median ${Math.round(pct(lt, 0.5))}ms, slowest ${Math.round(lt[lt.length - 1] ?? 0)}ms, errors ${stats.get('login (password)')?.errors ?? '?'}`);

  const customers = await Promise.all(CUSTOMERS.map(login));
  const pharmacies = (await Promise.all(PHARMACIES.map(login))).filter((p) => p.storeId);
  const results = [];
  for (const n of STEPS) results.push(await runLevel(n, customers, pharmacies));

  console.log('\n=== Summary  (خلاصہ)');
  for (const r of results) console.log(`${String(r.people).padStart(5)} people: ${r.good ? 'OK  ' : 'SLOW'}  p95 ${Math.round(r.worstP95)}ms, errors ${r.errPct.toFixed(1)}%, ${r.rps.toFixed(1)} requests/s`);
  const lastGood = results.filter((r) => r.good).pop();
  console.log(lastGood ? `This server handles about ${lastGood.people} people at the same moment.` : 'Even the first level was slow: check the server before launch.');
  process.exit(0);
})().catch((e) => { console.error(e.message); process.exit(1); });
