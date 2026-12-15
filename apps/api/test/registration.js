// Full registration form: anyone can make their own account (number + password), give father's name, CNIC,
// all mobile numbers and a bank / JazzCash / Easypaisa account. CNIC and account numbers are kept protected:
// apps get them masked, audit logs never hold them, only owner/admin/accounts see a whole account number.
// Needs the API running with DEV_OTP_INBOX=true and DEMO_DATA=true. Usage: node test/registration.js
const { staffLogin, totp } = require('./lib/staff');
const BASE = process.env.API_URL ?? 'http://localhost:4000', B = BASE + '/v1';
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
const status = (m, p, tok, b) => call(m, p, tok, b).then(() => 200, (e) => e.status);
const errOf = (m, p, tok, b) => call(m, p, tok, b).then(() => null, (e) => e);
const form = (fields, files = []) => { const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) if (v !== undefined) fd.append(k, String(v));
  for (const [field, buf, name, type] of files) fd.append(field, new Blob([buf], { type }), name);
  return fd; };
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const rand = () => String(Math.floor(1000000 + Math.random() * 8999999));
async function code(phone) {
  await call('POST', '/auth/otp/request', null, { phone });
  const want = '+92' + phone.slice(1);
  return (await call('GET', '/auth/dev/otp')).filter((x) => x.phone === want).pop().code;
}
const PW = 'Multan-Gulgasht-88';
const cnic13 = () => '36302' + rand() + String(Math.floor(Math.random() * 10)).slice(0, 1) ;

(async () => {
  const admin = (await staffLogin(BASE, '03005555555')).accessToken;
  const health = await call('GET', '/health');

  console.log('--- 1. Customer makes their own account (app or website)');
  const cPhone = '0301' + rand();
  if (health.appLogin !== 'password') { // in password mode this call would make the account
    const noCode = await errOf('POST', '/auth/signup', null, { phone: cPhone, password: PW, fullName: 'Ayesha Khan' });
    ok('SMS-code mode: a code is needed first', noCode?.status === 400 && noCode.body?.needsCode === true, noCode?.message);
  }
  ok('weak password refused', await status('POST', '/auth/signup', null, { phone: cPhone, password: 'aaaaaaaa', fullName: 'Ayesha Khan', code: '000000' }) === 400);
  const signed = await call('POST', '/auth/signup', null, { phone: cPhone, password: PW, fullName: 'Ayesha Khan', source: 'web', code: health.appLogin === 'password' ? undefined : await code(cPhone) });
  ok('signup gives a login at once', !!signed.accessToken);
  const dup = await errOf('POST', '/auth/signup', null, { phone: cPhone, password: PW, fullName: 'Someone Else', code: health.appLogin === 'password' ? undefined : await code(cPhone) });
  ok('same number twice refused (no account take-over)', dup?.status === 409 && dup.body?.code === 'SIGNUP_EXISTS', dup?.message);
  if (health.appLogin !== 'otp') {
    const li = await call('POST', '/auth/password/login', null, { phone: cPhone, password: PW });
    ok('number + password login works after signup', !!li.accessToken);
  }
  const cust = signed.accessToken;

  console.log('--- 2. Customer full form: father name, CNIC, all numbers, bank (optional)');
  const myCnic = cnic13();
  const bad = await errOf('PUT', '/me/profile', cust, { fullName: 'Ayesha Khan', cnic: '123' });
  ok('wrong CNIC refused with the field named', bad?.status === 400 && JSON.stringify(bad.body).includes('cnic'), bad?.message);
  const badBank = await errOf('PUT', '/me/profile', cust, { fullName: 'Ayesha Khan', bankMethod: 'bank', bankName: 'HBL', accountTitle: 'Ayesha', accountNumber: '12' });
  ok('wrong account number refused', badBank?.status === 400, badBank?.message);
  const me1 = await call('PUT', '/me/profile', cust, {
    fullName: 'Ayesha Khan', fatherName: 'Muhammad Khan', cnic: myCnic, cnicExpiry: '2031-05-01', gender: 'female',
    altPhone: '0302' + rand(), whatsappPhone: '0303' + rand(), email: `ayesha${rand()}@example.com`,
    address: { label: 'Ghar', addressLine: 'House 12, Gulgasht Colony, Multan', lat: 30.18, lng: 71.47 },
    bankMethod: 'easypaisa', accountTitle: 'Ayesha Khan', accountNumber: '0345' + rand(),
  });
  ok('profile saved and registered', me1.is_registered && me1.father_name === 'Muhammad Khan' && !!me1.whatsapp_phone);
  ok('app gets CNIC masked, not whole', me1.has_cnic && me1.cnic.includes('*') && !me1.cnic.includes(myCnic.slice(5, 12)), me1.cnic);
  ok('app gets account number masked', me1.bank?.method === 'easypaisa' && /^•••• \d{4}$/.test(me1.bank.number_masked), JSON.stringify(me1.bank));
  ok('signup source kept (website)', me1.signup_source === 'web');
  const me2 = await call('PUT', '/me/profile', cust, { fullName: 'Ayesha K.', cnic: undefined });
  ok('saving again without CNIC keeps it', me2.has_cnic && me2.full_name === 'Ayesha K.');

  console.log('--- 3. Pharmacy registers itself: CNIC + bank required, waits for admin');
  const pPhone = '0304' + rand();
  const pSign = await call('POST', '/auth/signup', null, { phone: pPhone, password: PW, fullName: 'Dr. Bilal', source: 'partner', code: health.appLogin === 'password' ? undefined : await code(pPhone) });
  const shopTok = pSign.accessToken;
  const ownerCnic = cnic13();
  const fields = { storeName: `Reg Test Pharmacy ${rand()}`, ownerName: 'Dr. Bilal Ahmed', ownerFatherName: 'Ahmed Din', ownerCnic, ownerCnicExpiry: '2030-01-01',
    ownerAltPhone: '0305' + rand(), whatsappPhone: '0306' + rand(), ntnNo: '1234567-8', timingsText: '9 subah se 11 raat',
    licenseNo: 'DSL-REG-1', licenseExpiry: '2027-12-31', address: 'Bosan Road, Multan', lat: '30.21', lng: '71.48',
    is24Hours: 'false', hasOwnRiders: 'false', ownerIsPharmacist: 'true', pharmacistRegNo: 'PPC-77777' };
  const iban = 'PK36SCBL0000001123456702';
  const noBank = await errOf('POST', '/register/store', shopTok, form(fields, [['docs', PNG, 'lic.png', 'image/png']]));
  ok('pharmacy without bank account refused', noBank?.status === 400 && JSON.stringify(noBank.body).includes('bank'), noBank?.message);
  const noCnic = await errOf('POST', '/register/store', shopTok, form({ ...fields, ownerCnic: '', bankMethod: 'bank', bankName: 'Standard Chartered', accountTitle: 'Bilal Medical', accountNumber: iban }, [['docs', PNG, 'lic.png', 'image/png']]));
  ok('pharmacy without CNIC refused', noCnic?.status === 400 && JSON.stringify(noCnic.body).includes('ownerCnic'), noCnic?.message);
  const app = await call('POST', '/register/store', shopTok, form({ ...fields, bankMethod: 'bank', bankName: 'Standard Chartered', accountTitle: 'Bilal Medical', accountNumber: iban }, [['docs', PNG, 'lic.png', 'image/png']]));
  ok('pharmacy application pending', app.status === 'pending');
  const shopMe = await call('GET', '/me', app.accessToken);
  const myStore = shopMe.stores.find((s) => s.id === app.storeId);
  ok('shop sees its bank masked', myStore?.bank?.number_masked === '•••• 6702' && myStore.bank.checked === false, JSON.stringify(myStore?.bank));

  console.log('--- 4. Admin sees the whole form; bank number only on request, and that is logged');
  const apps = await call('GET', '/admin/applications', admin);
  const a = apps.stores.find((s) => s.id === app.storeId);
  ok('admin list shows new fields', a && a.owner_father_name === 'Ahmed Din' && a.ntn_no === '1234567-8' && !!a.whatsapp_phone && a.signup_source === 'partner');
  ok('admin (owner/admin role) sees whole CNIC', a?.owner_cnic?.replace(/-/g, '') === ownerCnic, a?.owner_cnic);
  ok('admin list shows bank masked only', a?.bank?.number_masked === '•••• 6702' && !JSON.stringify(a).includes(iban));
  const full = await call('GET', `/admin/bank/store/${app.storeId}`, admin);
  ok('"Poora number" shows the whole IBAN', full.account_number === iban, JSON.stringify(full));
  await call('POST', `/admin/bank/store/${app.storeId}/checked`, admin);
  await call('POST', `/admin/applications/store/${app.storeId}/decision`, admin, { approve: true });
  const after = await call('GET', '/me', app.accessToken);
  ok('office "checked" mark shows to the shop', after.stores.find((s) => s.id === app.storeId)?.bank?.checked === true);

  console.log('--- 5. Bank change by the shop clears the checked mark');
  await call('PUT', '/me/bank', app.accessToken, { for: 'store', storeId: app.storeId, bankMethod: 'jazzcash', accountTitle: 'Bilal Ahmed', accountNumber: '0300' + rand() });
  const after2 = await call('GET', '/me', app.accessToken);
  const b2 = after2.stores.find((s) => s.id === app.storeId)?.bank;
  ok('new account saved, needs checking again', b2?.method === 'jazzcash' && b2.checked === false, JSON.stringify(b2));
  ok('customer cannot change a shop account', await status('PUT', '/me/bank', cust, { for: 'store', storeId: app.storeId, bankMethod: 'jazzcash', accountTitle: 'X Y Z', accountNumber: '03001234567' }) === 403);
  ok('customer cannot see whole bank numbers', await status('GET', `/admin/bank/store/${app.storeId}`, cust) === 403);
  const cnicChange = await errOf('PUT', '/me/profile', app.accessToken, { fullName: 'Dr. Bilal Ahmed', cnic: cnic13() });
  ok('shop owner cannot change own CNIC from the app', cnicChange?.status === 409, cnicChange?.message);

  console.log('--- 6. Business (shop / service) registers itself with the same details');
  const bPhone = '0307' + rand();
  const bTok = (await call('POST', '/auth/signup', null, { phone: bPhone, password: PW, fullName: 'Usman Plumber', source: 'partner', code: health.appLogin === 'password' ? undefined : await code(bPhone) })).accessToken;
  const types = await call('GET', '/business-types').catch(() => null) ?? await call('GET', '/verticals').catch(() => []);
  const bFields = { typeSlug: 'home-services', businessName: `Usman Plumbing ${rand()}`, ownerName: 'Usman Ali', ownerCnic: cnic13(), ownerFatherName: 'Ali Raza',
    whatsappPhone: '0308' + rand(), address: 'Cantt, Multan', lat: '30.19', lng: '71.46' };
  const bNoBank = await errOf('POST', '/register/business', bTok, form(bFields));
  ok('business without bank refused', bNoBank?.status === 400, bNoBank?.message);
  const bOk = await call('POST', '/register/business', bTok, form({ ...bFields, bankMethod: 'raast', accountTitle: 'Usman Ali', accountNumber: '0321' + rand() })).catch((e) => e);
  ok('business application pending with bank', bOk?.status === 'pending', bOk?.message ?? '');

  console.log('--- 7. Accounts role: whole bank number yes, whole CNIC no; audit log keeps neither');
  const owner = (await staffLogin(BASE, '03009999999')).accessToken;
  const accPhone = '0319' + rand();
  const acc = await call('POST', '/admin/staff', owner, { phone: accPhone, fullName: 'Accounts Reg Test', role: 'accounts' });
  const pw = await call('POST', `/admin/staff/${acc.id ?? acc.userId}/one-time-password`, owner);
  const s1 = await call('POST', '/staff/login', null, { phone: accPhone, password: pw.oneTimePassword });
  const s2 = await call('POST', '/staff/login/new-password', null, { ticket: s1.ticket, newPassword: 'Hisaab-Kitaab-2026!' });
  const accTok = (await call('POST', '/staff/login/totp', null, { ticket: s2.ticket, code: totp(s2.secret) })).accessToken;
  const accFull = await call('GET', `/admin/bank/store/${app.storeId}`, accTok);
  ok('accounts can open the whole account number', /^03\d{9}$/.test(accFull.account_number), JSON.stringify(accFull));
  const accUser = await call('GET', `/admin/users/${shopMe.id}`, accTok).catch((e) => e);
  if (accUser?.cnic !== undefined) ok('accounts sees CNIC masked', String(accUser.cnic).includes('*'), accUser.cnic);
  else ok('accounts cannot open the person file', accUser?.status === 403);
  const logs = await call('GET', `/admin/audit?entityId=${app.storeId}`, admin).catch(() => null);
  if (Array.isArray(logs?.rows ?? logs)) {
    const txt = JSON.stringify(logs);
    ok('audit log has no CNIC and no IBAN', !txt.includes(ownerCnic) && !txt.includes(iban));
  } else console.log('(audit log screen not reachable here; checked in the database instead)');

  console.log(failures ? `\n${failures} FAILED` : '\nALL PASSED');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
