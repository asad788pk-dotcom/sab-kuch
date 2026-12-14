#!/usr/bin/env node
// Owner / staff password set straight on the server computer, without an SMS code (testing period, or a
// locked-out owner). Reads one line of JSON from stdin, so the password never appears in a command line,
// a file or the logs:
//   echo '{"phone":"03001234567","password":"...","owner":true,"newAuthenticator":false}' \
//     | docker compose exec -T api node scripts/staff-password.js
// Used by local-test/ADMIN-PASSWORD.bat and deploy/server/admin-password.sh.
//   phone             the staff member's mobile number
//   password          new password (same rules as the admin panel: 10+ characters, not common, not the number)
//   owner             true: make this number an owner (super admin) of Multan if it isn't staff yet
//   newAuthenticator  true: forget the authenticator, so the next login shows a new QR to scan
// The authenticator code is still needed to open the panel; wrong tries still lock the login.
const argon2 = require('argon2');
const { Client } = require('pg');

const ARGON = { type: argon2.argon2id, memoryCost: 19_456, timeCost: 2, parallelism: 1 }; // as staff-auth.service.ts
const COMMON = ['password', '12345678', '123456789', '1234567890', 'qwerty', 'pakistan', 'sabkuch', 'admin', 'letmein', '11111111'];
const fail = (m) => { console.error(m); process.exit(1); };

function readStdin() {
  return new Promise((resolve, reject) => {
    let s = '';
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', (d) => { s += d; if (s.length > 4096) reject(new Error('too long')); });
    process.stdin.on('end', () => resolve(s));
    process.stdin.on('error', reject);
  });
}

(async () => {
  if (!process.env.DATABASE_URL) fail('DATABASE_URL is not set.');
  let input;
  try { input = JSON.parse((await readStdin()).replace(/^﻿/, '').trim()); } catch { fail('Input samajh nahi aaya.'); }
  const d = String(input.phone || '').replace(/\D/g, '');
  const phone = /^03\d{9}$/.test(d) ? '+92' + d.slice(1) : /^923\d{9}$/.test(d) ? '+' + d : null;
  if (!phone) fail('Mobile number theek nahi. 03xx xxxxxxx likhein.');
  const p = input.password;
  const digits = phone.replace(/\D/g, '').slice(-10);
  // Same rules as staff-auth.service.ts checkPassword; the message says which one failed (never the password).
  if (typeof p !== 'string' || p.length < 10) fail('Password kam az kam 10 harf ka ho.');
  if (p.length > 128) fail('Password 128 harf se chhota ho.');
  if (new Set(p).size < 5) fail('Password mein kam az kam 5 alag alag harf ya hindse hon (jaise aaaa1111 nahi chalega).');
  if (COMMON.some((c) => p.toLowerCase().includes(c))) fail(`Password mein yeh aam lafz ya hindse na hon: ${COMMON.join(', ')}.`);
  if (p.replace(/\D/g, '').includes(digits)) fail('Password mein apna mobile number na ho.');

  const c = new Client({ connectionString: process.env.DATABASE_URL });
  await c.connect();
  try {
    await c.query('BEGIN');
    let u = (await c.query(
      `SELECT id, role::text AS role, is_active FROM users WHERE phone = $1`, [phone])).rows[0];
    const staffRoles = ['super_admin', 'admin', 'ops', 'support', 'accounts', 'logistics', 'marketing'];
    if (!u || !staffRoles.includes(u.role)) {
      if (!input.owner) fail('Yeh number staff ka nahi. Owner banane ke liye "owner" chunein, ya admin panel se staff banayein.');
      u = (await c.query(
        `INSERT INTO users (phone, full_name, role, city_id)
         VALUES ($1, 'Admin', 'super_admin', (SELECT id FROM cities WHERE slug = 'multan'))
         ON CONFLICT (phone) DO UPDATE SET role = 'super_admin', city_id = COALESCE(users.city_id, EXCLUDED.city_id)
         RETURNING id, role::text AS role, is_active`, [phone])).rows[0];
    }
    if (!u.is_active) await c.query(`UPDATE users SET is_active = TRUE WHERE id = $1`, [u.id]);
    const hash = await argon2.hash(p, ARGON);
    const fresh = !!input.newAuthenticator;
    await c.query(
      `INSERT INTO staff_credentials (user_id, password_hash, password_set_at) VALUES ($1, $2, NOW())
       ON CONFLICT (user_id) DO UPDATE SET password_hash = EXCLUDED.password_hash, password_set_at = NOW(),
         failed_count = 0, locked_until = NULL, updated_at = NOW(),
         totp_secret_enc = CASE WHEN $3 THEN NULL ELSE staff_credentials.totp_secret_enc END,
         totp_enabled = CASE WHEN $3 THEN FALSE ELSE staff_credentials.totp_enabled END,
         last_totp_step = CASE WHEN $3 THEN NULL ELSE staff_credentials.last_totp_step END`, [u.id, hash, fresh]);
    // Old admin-panel sessions of this person end.
    await c.query(`UPDATE refresh_tokens SET revoked_at = NOW() WHERE user_id = $1 AND kind = 'staff' AND revoked_at IS NULL`, [u.id]);
    await c.query(
      `INSERT INTO audit_logs (actor_user_id, action, entity_type, entity_id, after) VALUES (NULL, 'staff.password_set_server', 'staff', $1, $2)`,
      [u.id, { role: u.role, newAuthenticator: fresh }]);
    await c.query('COMMIT');
    const totp = (await c.query(`SELECT totp_enabled FROM staff_credentials WHERE user_id = $1`, [u.id])).rows[0];
    console.log(`OK: ${phone.slice(0, 6)}***** (${u.role}) ka password set ho gaya.`);
    console.log(totp && totp.totp_enabled
      ? 'Admin panel mein number + password likhein, phir authenticator app ka 6 hindson wala code.'
      : 'Admin panel mein number + password likhein. Pehli dafa QR code aayega: authenticator app se scan karein.');
  } catch (e) {
    await c.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    await c.end();
  }
})().catch((e) => fail(e.message));
