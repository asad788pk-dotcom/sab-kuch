#!/usr/bin/env node
// Owner locked out (forgot password / lost the phone with the authenticator)? Run on the server:
//   DATABASE_URL=... node scripts/staff-reset.js 03001234567
// Clears that staff member's password, authenticator and sessions; they do "Pehli dafa login" again
// (SMS code + new password + scan the QR). Only works for staff numbers.
const { Client } = require('pg');
const raw = String(process.argv[2] || '').replace(/\D/g, '');
const phone = /^03\d{9}$/.test(raw) ? '+92' + raw.slice(1) : /^923\d{9}$/.test(raw) ? '+' + raw : null;
if (!phone || !process.env.DATABASE_URL) { console.error('Usage: DATABASE_URL=... node scripts/staff-reset.js 03xxxxxxxxx'); process.exit(1); }
(async () => {
  const c = new Client({ connectionString: process.env.DATABASE_URL });
  await c.connect();
  const u = (await c.query(`SELECT id, role FROM users WHERE phone = $1 AND role::text IN ('super_admin','admin','ops','support','accounts','logistics','marketing')`, [phone])).rows[0];
  if (!u) { console.error('Yeh staff number nahi.'); process.exit(1); }
  await c.query(`DELETE FROM staff_credentials WHERE user_id = $1`, [u.id]);
  await c.query(`UPDATE refresh_tokens SET revoked_at = NOW() WHERE user_id = $1 AND kind = 'staff' AND revoked_at IS NULL`, [u.id]);
  await c.query(`INSERT INTO audit_logs (actor_user_id, action, entity_type, entity_id, after) VALUES (NULL, 'staff.reset_server', 'staff', $1, '{}')`, [u.id]);
  console.log(`Reset done for ${phone.slice(0, 6)}***** (${u.role}). Ab admin panel par "Pehli dafa login" karein.`);
  await c.end();
})().catch((e) => { console.error(e.message); process.exit(1); });
