#!/usr/bin/env node
// Cold-fetch timing + disk cache warm-up for the Zama FHE key + CRS over the Nym mixnet.
//   node scripts/nym/warm-key.mjs [--refresh] [--cache .cache/nym/fhe-key-97]
// Run with --refresh to ignore the disk cache and measure a full cold download.
// Brings the tunnel up through enterMixnetApp, so it prints [nym] TUNNEL_READY and can be
// wrapped in scripts/nym/supervise.mjs; key fetches go through the fail-closed guard.
import { ALLOWED_HOSTS, enterMixnetApp } from './transport.mjs';
import { getFheKeyOverMixnet } from './fhe-key.mjs';

const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : fallback;
};
const cachePrefix = arg('cache', '.cache/nym/fhe-key-97');
const refresh = process.argv.includes('--refresh');
const log = (s) => console.log(`[${new Date().toISOString().slice(11, 19)}] ${s}`);

const t0 = Date.now();
const app = await enterMixnetApp({ allowHosts: ALLOWED_HOSTS, quiet: true });
log(`tunnel ready in ${app.setupSeconds.toFixed(1)}s`);

try {
  const key = await getFheKeyOverMixnet({ mixFetch: app.fetch, cachePrefix, refresh, log });
  log(`done in ${((Date.now() - t0) / 1000).toFixed(1)}s total (fromCache=${Boolean(key.fromCache)})`);
  log(`public key ${key.publicKeyBytes.bytes.byteLength} B id=${key.publicKeyBytes.id}`);
  log(`crs ${key.crsBytes.bytes.byteLength} B id=${key.crsBytes.id} capacity=${key.crsBytes.capacity}`);
  const summary = await app.close();
  log(`bypass detector: ${summary.bypasses === 0 ? 'CLEAN (0 bypasses)' : 'FAILED'} | mixnet calls: ${app.calls.length}`);
  process.exit(summary.bypasses === 0 ? 0 : 1);
} catch (e) {
  await app.close({ assert: false }).catch(() => {});
  console.error(`warm-key failed: ${e?.message ?? e}`);
  process.exit(1);
}
