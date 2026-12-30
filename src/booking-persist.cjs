'use strict';
const fs = require('node:fs');
const path = require('node:path');
const {Client} = require('pg');

function client() {
  const url = process.env.DATABASE_URL;
  const ssl = /supabase\.|neon\.tech|sslmode=require/i.test(url) ? {rejectUnauthorized: false} : undefined;
  return new Client({connectionString: url, ssl});
}

function walk(dir, base, files) {
  if (!fs.existsSync(dir)) return;
  for (const name of fs.readdirSync(dir)) {
    const p = path.join(dir, name);
    const st = fs.statSync(p);
    if (st.isDirectory()) walk(p, base, files);
    else if (!name.endsWith('-shm')) files[path.relative(base, p)] = fs.readFileSync(p).toString('base64');
  }
}

async function withDb(fn) {
  const db = client();
  await db.connect();
  try {
    await db.query(`CREATE TABLE IF NOT EXISTS asman_booking_blob (
      id INTEGER PRIMARY KEY,
      generation BIGINT NOT NULL,
      bytes BYTEA NOT NULL
    )`);
    return await fn(db);
  } finally { await db.end(); }
}

async function restore(dir) {
  if (!process.env.DATABASE_URL) return 0;
  return withDb(async db => {
    const row = (await db.query('SELECT generation, bytes FROM asman_booking_blob WHERE id=1')).rows[0];
    if (!row) return 0;
    const root = path.join(dir, 'booking-d1');
    fs.rmSync(root, {recursive: true, force: true});
    const files = JSON.parse(Buffer.from(row.bytes).toString('utf8'));
    for (const [rel, b64] of Object.entries(files)) {
      const dest = path.join(root, rel);
      fs.mkdirSync(path.dirname(dest), {recursive: true});
      fs.writeFileSync(dest, Buffer.from(b64, 'base64'));
    }
    return Number(row.generation) || 0;
  });
}

async function generation() {
  if (!process.env.DATABASE_URL) return 0;
  return withDb(async db => {
    const row = (await db.query('SELECT generation FROM asman_booking_blob WHERE id=1')).rows[0];
    return row ? Number(row.generation) : 0;
  });
}

async function save(mf, dir, current) {
  if (!process.env.DATABASE_URL) return current;
  const d1 = await mf.getD1Database('DB');
  try { await d1.exec('PRAGMA wal_checkpoint(TRUNCATE)'); } catch {}
  const root = path.join(dir, 'booking-d1');
  const files = {};
  walk(root, root, files);
  if (!Object.keys(files).length) return current;
  const bytes = Buffer.from(JSON.stringify(files));
  return withDb(async db => {
    const next = (current || 0) + 1;
    await db.query(`INSERT INTO asman_booking_blob(id, generation, bytes) VALUES (1,$1,$2)
      ON CONFLICT (id) DO UPDATE SET generation=excluded.generation, bytes=excluded.bytes`, [next, bytes]);
    return next;
  });
}

// Serialize restore/mutate/persist with the inbox consumer across active hosts.
async function withBookingLock(work) {
  if (!process.env.DATABASE_URL) return work();
  const db = client();
  await db.connect();
  try {
    await db.query('BEGIN');
    await db.query('SELECT pg_advisory_xact_lock(9117, 90008743)');
    const result = await work();
    await db.query('COMMIT');
    return result;
  } finally { await db.end(); }
}

module.exports = {restore, save, generation, withBookingLock};
