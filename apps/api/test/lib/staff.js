// Staff (admin panel) login for test scripts: password + authenticator code, like a person would.
// First run for a number: SMS code from the local inbox (DEV_OTP_INBOX=true) + password, then the
// authenticator secret is kept in the OS temp folder so later runs can make codes.
// If a number was set up elsewhere and the secret is unknown, reset it:
//   DATABASE_URL=... node scripts/staff-reset.js 03xxxxxxxxx
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
function fromB32(s) {
  let bits = 0, value = 0; const out = [];
  for (const ch of s) { value = (value << 5) | B32.indexOf(ch); bits += 5; if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8; } }
  return Buffer.from(out);
}
function totp(secret, step = Math.floor(Date.now() / 30000)) {
  const msg = Buffer.alloc(8); msg.writeBigUInt64BE(BigInt(step));
  const h = crypto.createHmac('sha1', fromB32(secret)).update(msg).digest();
  const o = h[h.length - 1] & 15;
  return String((((h[o] & 0x7f) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3]) % 1e6).padStart(6, '0');
}

const TEST_PASSWORD = 'Test-Staff-Login-2026!';
const store = (base) => path.join(os.tmpdir(), `sabkuch-staff-${crypto.createHash('sha1').update(base).digest('hex').slice(0, 8)}.json`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Wait for a fresh 30 s step: each authenticator code works once. */
async function freshCode(secret, used) {
  for (;;) {
    const step = Math.floor(Date.now() / 30000);
    if (step !== used) return { code: totp(secret, step), step };
    await sleep(1000);
  }
}

async function staffLogin(base, phone, password = TEST_PASSWORD) {
  const B = base + '/v1';
  const post = async (p, b) => {
    const r = await fetch(B + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) });
    const j = await r.json().catch(() => null);
    if (!r.ok) { const e = new Error(`POST ${p} -> ${r.status} ${JSON.stringify(j)}`); e.status = r.status; e.body = j; throw e; }
    return j;
  };
  const file = store(base);
  const saved = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
  const e164 = '+92' + phone.replace(/\D/g, '').slice(-10);
  let step;
  try {
    step = await post('/staff/login', { phone, password });
  } catch (e) {
    if (e.status !== 401) throw e;
    // Not set up yet (or reset): SMS code + password.
    await post('/staff/setup/code', { phone });
    const inbox = await fetch(B + '/auth/dev/otp').then((r) => r.json());
    const code = inbox.filter((x) => x.phone === e164).pop()?.code;
    if (!code) throw new Error(`staff login failed for ${phone} and no setup code arrived (already set up with another password? run scripts/staff-reset.js)`);
    step = await post('/staff/setup', { phone, code, password });
  }
  if (step.step === 'enroll') saved[e164] = { secret: step.secret, used: null };
  const s = saved[e164];
  if (!s) throw new Error(`authenticator secret for ${phone} unknown here: run scripts/staff-reset.js ${phone}`);
  const { code, step: used } = await freshCode(s.secret, s.used);
  const out = await post('/staff/login/totp', { ticket: step.ticket, code });
  saved[e164] = { secret: s.secret, used };
  fs.writeFileSync(file, JSON.stringify(saved), { mode: 0o600 });
  return out; // { accessToken, refreshToken, role, perms, ... }
}

/** The authenticator secret this helper keeps for a number (for replay tests). */
function savedSecret(base, phone) {
  const file = store(base);
  const e164 = '+92' + phone.replace(/\D/g, '').slice(-10);
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8'))[e164] ?? null : null;
}

module.exports = { staffLogin, totp, savedSecret, TEST_PASSWORD };
