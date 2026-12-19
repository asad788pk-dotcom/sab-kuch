// SAB KUCH server: keeps an Oracle Cloud "Always Free" server from being taken back as idle.
// Oracle may reclaim a free server when, over 7 days, its processor, network AND memory use all stay under 20%.
// A test server is quiet most of the day, so this small helper holds some memory (and touches it now and then so it
// stays real) until the whole machine uses at least KEEP_MEMORY_PCT percent. When the app itself needs more memory,
// the helper lets go again. KEEP_MEMORY_PCT=0 (the default off Oracle) means it does nothing.
// Runs as the "keepawake" service in deploy/server/docker-compose.server.yml; the numbers come from .env.server.
'use strict';
const fs = require('fs');

const PCT = Math.max(0, Math.min(60, Number(process.env.KEEP_MEMORY_PCT || 0)));
const MAX_MB = Math.max(0, Number(process.env.KEEP_MEMORY_MAX_MB || 4096));
const CHUNK = 64 * 1024 * 1024; // hold memory in 64 MB pieces
const MB = 1024 * 1024;
const held = [];

function meminfo() {
  const t = fs.readFileSync('/proc/meminfo', 'utf8');
  const kb = (k) => Number((t.match(new RegExp('^' + k + ':\\s+(\\d+)', 'm')) || [])[1] || 0) * 1024;
  return { total: kb('MemTotal'), avail: kb('MemAvailable') };
}

function touch() {
  // Write one byte on every 4 KB page so the memory stays in use and is not pushed out to swap.
  for (const b of held) for (let i = 0; i < b.length; i += 4096) b[i] = (b[i] + 1) & 255;
}

let last = '';
function step() {
  const { total, avail } = meminfo();
  if (!total) return;
  const used = total - avail;
  const want = (total * PCT) / 100; // bring the machine up to this
  const tooMuch = (total * (PCT + 20)) / 100; // above this the app needs the room: give some back
  const maxChunks = Math.floor((MAX_MB * MB) / CHUNK);
  if (used < want && held.length < maxChunks) {
    const n = Math.min(maxChunks - held.length, Math.ceil((want - used) / CHUNK) + 1);
    for (let i = 0; i < n; i++) held.push(Buffer.alloc(CHUNK, 1));
  } else if (used > tooMuch && held.length) {
    held.splice(-Math.min(held.length, Math.ceil((used - tooMuch) / CHUNK)));
    if (global.gc) global.gc();
  }
  touch();
  const now = meminfo();
  const line = `memory ${Math.round(((now.total - now.avail) * 100) / now.total)}% of ${Math.round(now.total / 1024 / MB)} GB, ` +
    `helper holds ${Math.round((held.length * CHUNK) / MB)} MB (target ${PCT}%)`;
  if (line !== last) console.log(new Date().toISOString(), line);
  last = line;
}

if (!PCT) {
  console.log('KEEP_MEMORY_PCT is 0: nothing to do (only needed on Oracle Cloud free servers).');
  setInterval(() => {}, 1 << 30);
} else {
  step();
  setInterval(step, Number(process.env.KEEP_MEMORY_EVERY_SEC || 60) * 1000);
}
