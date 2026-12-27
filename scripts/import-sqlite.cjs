'use strict';
const fs = require('node:fs');
const path = require('node:path');
const {DatabaseSync} = require('node:sqlite');
const {Client} = require('pg');

const source = process.argv[2];
if (!source || !process.env.DATABASE_URL) {
  console.error('usage: DATABASE_URL=... node scripts/import-sqlite.cjs <sqlite-dir>');
  process.exit(1);
}

const files = [
  'asman-control.sqlite',
  'parts.sqlite',
  'stopped-vehicles.sqlite',
  'stock.sqlite',
  'reports.sqlite',
  'asman-legacy-history.sqlite'
];

function quote(name) { return '"' + name.replace(/"/g, '""') + '"'; }

(async () => {
  const pg = new Client({
    connectionString: process.env.DATABASE_URL,
    ssl: /supabase\.|neon\.tech|sslmode=require/i.test(process.env.DATABASE_URL) ? {rejectUnauthorized: false} : undefined
  });
  await pg.connect();
  for (const file of files) {
    const full = path.join(source, file);
    if (!fs.existsSync(full)) continue;
    const db = new DatabaseSync(full, {readOnly: true});
    const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").all();
    for (const {name} of tables) {
      const rows = db.prepare('SELECT * FROM ' + quote(name)).all();
      if (!rows.length) continue;
      const cols = Object.keys(rows[0]);
      const sql = `INSERT INTO ${quote(name)} (${cols.map(quote).join(',')}) OVERRIDING SYSTEM VALUE VALUES (${cols.map((_, i) => '$' + (i + 1)).join(',')}) ON CONFLICT DO NOTHING`;
      for (const row of rows) await pg.query(sql, cols.map(c => row[c]));
      console.log(file, name, rows.length);
      if (cols.includes('id') || cols.includes('seq')) {
        const col = cols.includes('id') ? 'id' : 'seq';
        try { await pg.query(`SELECT setval(pg_get_serial_sequence($1,$2), COALESCE((SELECT MAX(${quote(col)}) FROM ${quote(name)}),1))`, [name, col]); } catch {}
      }
    }
    db.close();
  }
  const blobRoot = path.join(source, 'booking-d1');
  if (fs.existsSync(blobRoot)) {
    const packed = {};
    const walk = dir => {
      for (const name of fs.readdirSync(dir)) {
        const p = path.join(dir, name);
        if (fs.statSync(p).isDirectory()) walk(p);
        else if (!name.endsWith('-shm')) packed[path.relative(blobRoot, p)] = fs.readFileSync(p).toString('base64');
      }
    };
    walk(blobRoot);
    await pg.query(`CREATE TABLE IF NOT EXISTS asman_booking_blob (id INTEGER PRIMARY KEY, generation BIGINT NOT NULL, bytes BYTEA NOT NULL)`);
    await pg.query(`INSERT INTO asman_booking_blob(id, generation, bytes) VALUES (1,1,$1)
      ON CONFLICT (id) DO UPDATE SET generation=asman_booking_blob.generation+1, bytes=excluded.bytes`, [Buffer.from(JSON.stringify(packed))]);
    console.log('booking-d1 files', Object.keys(packed).length);
  }
  await pg.end();
})().catch(err => { console.error(err); process.exit(1); });
