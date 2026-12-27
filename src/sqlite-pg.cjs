'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {Worker} = require('node:worker_threads');

function startWorker() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'asman-pg-'));
  const req = path.join(dir, 'req.json');
  const out = path.join(dir, 'res.json');
  const state = new Int32Array(new SharedArrayBuffer(8));
  const worker = new Worker(path.join(__dirname, 'sqlite-pg-worker.cjs'), {
    workerData: {url: process.env.DATABASE_URL, state: state.buffer, req, out}
  });
  Atomics.wait(state, 0, 0, 15000);
  if (Atomics.load(state, 0) !== 1) {
    let detail = 'اتصال پایگاه داده برقرار نشد.';
    try { detail = JSON.parse(fs.readFileSync(out, 'utf8')).error || detail; } catch {}
    worker.terminate();
    throw Error(detail);
  }
  return {worker, state, dir, req, out};
}

function request(conn, op, sql, params) {
  if (op !== 'close') fs.writeFileSync(conn.req, JSON.stringify({op, sql, params}));
  Atomics.store(conn.state, 1, op === 'close' ? 3 : 1);
  Atomics.store(conn.state, 0, 4);
  Atomics.notify(conn.state, 0);
  Atomics.wait(conn.state, 0, 4, 30000);
  if (Atomics.load(conn.state, 0) !== 2) throw Error('پایگاه داده پاسخ نداد.');
  let parsed = {ok: true, rows: [], rowCount: 0, lastInsertRowid: 0};
  if (op !== 'close') parsed = JSON.parse(fs.readFileSync(conn.out, 'utf8'));
  Atomics.store(conn.state, 0, 1);
  Atomics.notify(conn.state, 0);
  if (!parsed.ok) throw Error(parsed.error || 'خطای پایگاه داده');
  return parsed;
}

class Statement {
  constructor(db, sql) { this.db = db; this.sql = sql; }
  get(...params) { return request(this.db.conn, 'query', this.sql, params).rows[0]; }
  all(...params) { return request(this.db.conn, 'query', this.sql, params).rows; }
  run(...params) {
    const r = request(this.db.conn, 'query', this.sql, params);
    return {changes: r.rowCount, lastInsertRowid: r.lastInsertRowid};
  }
  *iterate(...params) { for (const row of this.all(...params)) yield row; }
}

class DatabaseSync {
  constructor() {
    if (!process.env.DATABASE_URL) throw Error('DATABASE_URL تنظیم نشده است.');
    this.conn = startWorker();
  }
  exec(sql) { request(this.conn, 'exec', sql, []); }
  prepare(sql) { return new Statement(this, sql); }
  close() {
    try { request(this.conn, 'close', '', []); } catch {}
    this.conn.worker.terminate();
    fs.rmSync(this.conn.dir, {recursive: true, force: true});
  }
}

module.exports = {DatabaseSync};
