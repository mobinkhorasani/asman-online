'use strict';
const fs = require('node:fs');
const path = require('node:path');

const pathname = 'asman/data.json';

function enabled() {
  return !!(process.env.BLOB_READ_WRITE_TOKEN || process.env.BLOB_STORE_ID || process.env.VERCEL_OIDC_TOKEN);
}

function walk(dir, base, files) {
  if (!fs.existsSync(dir)) return;
  for (const name of fs.readdirSync(dir)) {
    const p = path.join(dir, name);
    const st = fs.statSync(p);
    if (st.isDirectory()) walk(p, base, files);
    else if (!name.endsWith('-shm') && !p.includes(`${path.sep}uploads${path.sep}`)) files[path.relative(base, p)] = fs.readFileSync(p).toString('base64');
  }
}

function unpack(dir, files) {
  fs.rmSync(dir, {recursive: true, force: true});
  fs.mkdirSync(dir, {recursive: true});
  for (const [rel, b64] of Object.entries(files)) {
    const dest = path.join(dir, rel);
    fs.mkdirSync(path.dirname(dest), {recursive: true});
    fs.writeFileSync(dest, Buffer.from(b64, 'base64'));
  }
}

async function blobApi() {
  return import('@vercel/blob');
}

function packDir(dir) {
  const files = {};
  walk(dir, dir, files);
  return files;
}

async function readBlob(name) {
  const {get} = await blobApi();
  const found = await get(name, {access: 'private', useCache: false});
  if (!found || found.statusCode !== 200 || !found.stream) return null;
  const chunks = [];
  for await (const chunk of found.stream) chunks.push(Buffer.from(chunk));
  return Buffer.concat(chunks);
}

async function writeBlob(name, body, contentType) {
  const {put} = await blobApi();
  await put(name, body, {access: 'private', allowOverwrite: true, addRandomSuffix: false, contentType, cacheControlMaxAge: 60});
}

async function restore(dir, seedDir) {
  fs.mkdirSync(dir, {recursive: true});
  if (!enabled()) {
    if (seedDir && fs.existsSync(seedDir) && !fs.existsSync(path.join(dir, 'asman-control.sqlite'))) unpack(dir, packDir(seedDir));
    return false;
  }
  try {
    const raw = await readBlob(pathname).catch(e => { if (/not found|404/i.test(String(e.message || e))) return null; throw e; });
    if (raw) {
      unpack(dir, JSON.parse(raw.toString('utf8')));
      return true;
    }
  } catch (e) {
    if (!/not found|404/i.test(String(e.message || e))) console.error('blob restore', e.message);
  }
  if (seedDir && fs.existsSync(seedDir)) unpack(dir, packDir(seedDir));
  return false;
}

async function save(dir) {
  if (!enabled()) return;
  await writeBlob(pathname, JSON.stringify(packDir(dir)), 'application/json');
}

function uploadId(id) {
  return typeof id === 'string' && /^[a-f0-9]{32}$/.test(id) ? id : null;
}

async function saveChunk(dir, id, index, total, buf) {
  const key = uploadId(id);
  if (!key || !Number.isInteger(index) || !Number.isInteger(total) || index < 0 || total < 1 || total > 64 || index >= total) {
    throw Object.assign(Error('بارگذاری نامعتبر است.'), {status: 400});
  }
  if (enabled()) {
    await writeBlob(`asman/uploads/${key}/${index}`, buf, 'application/octet-stream');
    await writeBlob(`asman/uploads/${key}/meta`, JSON.stringify({total}), 'application/json');
    return;
  }
  const folder = path.join(dir, 'uploads', key);
  fs.mkdirSync(folder, {recursive: true});
  fs.writeFileSync(path.join(folder, String(index)), buf);
  fs.writeFileSync(path.join(folder, 'meta'), JSON.stringify({total}));
}

async function loadUpload(dir, id) {
  const key = uploadId(id);
  if (!key) throw Object.assign(Error('بارگذاری نامعتبر است.'), {status: 400});
  let total;
  const parts = [];
  if (enabled()) {
    const meta = await readBlob(`asman/uploads/${key}/meta`);
    if (!meta) throw Object.assign(Error('بارگذاری کامل نشد.'), {status: 400});
    total = JSON.parse(meta.toString('utf8')).total;
    for (let i = 0; i < total; i++) {
      const part = await readBlob(`asman/uploads/${key}/${i}`);
      if (!part) throw Object.assign(Error('بارگذاری کامل نشد.'), {status: 400});
      parts.push(part);
    }
    const {del} = await blobApi();
    await del([`asman/uploads/${key}/meta`, ...Array.from({length: total}, (_, i) => `asman/uploads/${key}/${i}`)]).catch(() => {});
  } else {
    const folder = path.join(dir, 'uploads', key);
    const meta = JSON.parse(fs.readFileSync(path.join(folder, 'meta'), 'utf8'));
    total = meta.total;
    for (let i = 0; i < total; i++) parts.push(fs.readFileSync(path.join(folder, String(i))));
    fs.rmSync(folder, {recursive: true, force: true});
  }
  return Buffer.concat(parts);
}

module.exports = {enabled, restore, save, saveChunk, loadUpload};
