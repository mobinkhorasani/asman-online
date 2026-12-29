'use strict';
const path = require('node:path');
const Module = require('node:module');
const load = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === 'node:sqlite' && process.env.DATABASE_URL) return require('./src/sqlite-pg.cjs');
  return load.apply(this, arguments);
};
const blobPersist = require('./src/blob-persist.cjs');
const dataPath = process.env.ASMAN_DATA_DIR || path.join(__dirname, 'local-data-v2');
const seedDir = process.env.ASMAN_SEED_DIR || path.join(__dirname, 'seed');

(async () => {
  if (!process.env.DATABASE_URL) await blobPersist.restore(dataPath, seedDir);
  const {boot} = require('./launcher.cjs');
  const app = await boot({dataPath});
  if (!process.env.DATABASE_URL) await blobPersist.save(dataPath);
  console.log('Asman Online | ' + app.url);
  const stop = () => app.close().then(() => process.env.DATABASE_URL ? undefined : blobPersist.save(dataPath)).then(() => process.exit(0)).catch(() => process.exit(0));
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
})().catch(e => { console.error(e); process.exitCode = 1; });
