#!/usr/bin/env node
// Applies packages/db/migrations/*.sql then packages/db/seeds/*.sql (and demo/*.sql when DEMO_DATA=true),
// once each, in name order.
// Applied files are recorded in schema_migrations, so running this on every start is safe.
// Usage: DATABASE_URL=... node scripts/migrate.js [dbDir]   (dbDir defaults to ../../packages/db)
const fs = require('fs');
const path = require('path');
const { Client } = require('pg');

const dbDir = path.resolve(process.argv[2] || path.join(__dirname, '..', '..', '..', 'packages', 'db'));
const url = process.env.DATABASE_URL;
if (!url) { console.error('[migrate] DATABASE_URL is not set'); process.exit(1); }

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function connect() {
  // A freshly created database can take a few seconds to accept connections.
  for (let i = 1; ; i++) {
    const c = new Client({ connectionString: url });
    try { await c.connect(); return c; } catch (e) {
      await c.end().catch(() => {});
      if (i >= 15) throw e;
      console.log(`[migrate] database not ready (${e.code || e.message}), retry ${i}/15`);
      await sleep(2000);
    }
  }
}

(async () => {
  const c = await connect();
  try {
    await c.query('SELECT pg_advisory_lock(727274)'); // one migrator at a time
    await c.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
      name TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`);
    const done = new Set((await c.query('SELECT name FROM schema_migrations')).rows.map((r) => r.name));
    let applied = 0;
    const kinds = ['migrations', 'seeds'];
    if (process.env.DEMO_DATA === 'true') kinds.push('demo'); // local testing only
    for (const kind of kinds) {
      const dir = path.join(dbDir, kind);
      if (!fs.existsSync(dir)) continue;
      for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.sql')).sort()) {
        const name = `${kind}/${f}`;
        if (done.has(name)) continue;
        console.log(`[migrate] applying ${name}`);
        await c.query('BEGIN');
        try {
          await c.query(fs.readFileSync(path.join(dir, f), 'utf8'));
          await c.query('INSERT INTO schema_migrations (name) VALUES ($1)', [name]);
          await c.query('COMMIT');
          applied++;
        } catch (e) {
          await c.query('ROLLBACK');
          throw new Error(`${name} failed: ${e.message}`);
        }
      }
    }
    console.log(applied ? `[migrate] ${applied} file(s) applied` : '[migrate] database is up to date');

    // ADMIN_PHONE=03001234567 (comma-separated for several): make these numbers admins of Multan, so the
    // owner can log in to the admin panel without touching the database. Re-running is harmless.
    for (const raw of (process.env.ADMIN_PHONE || '').split(',').map((x) => x.trim()).filter(Boolean)) {
      const d = raw.replace(/[^\d]/g, '');
      const phone = /^03\d{9}$/.test(d) ? '+92' + d.slice(1) : /^923\d{9}$/.test(d) ? '+' + d : null;
      if (!phone) { console.warn(`[migrate] ADMIN_PHONE "${raw}" is not a Pakistani mobile number, skipped`); continue; }
      await c.query(
        `INSERT INTO users (phone, full_name, role, city_id)
         VALUES ($1, 'Admin', 'admin', (SELECT id FROM cities WHERE slug = 'multan'))
         ON CONFLICT (phone) DO UPDATE SET role = CASE WHEN users.role = 'super_admin' THEN users.role ELSE 'admin' END,
           city_id = COALESCE(users.city_id, EXCLUDED.city_id)`, [phone]);
      console.log(`[migrate] admin access set for ${phone.slice(0, 6)}*****`);
    }
  } finally {
    await c.end();
  }
})().catch((e) => { console.error('[migrate]', e.message); process.exit(1); });
