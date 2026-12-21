#!/usr/bin/env node
// Cold-fetch timing + disk cache warm-up for the Zama FHE key + CRS over the Nym mixnet.
//   node scripts/nym/warm-key.mjs [--refresh] [--cache .cache/nym/fhe-key-97]
// Run with --refresh to ignore the disk cache and measure a full cold download.
import { setupMixTunnel, disconnectMixTunnel, mixFetch } from '@nymproject/mix-fetch';

import { getFheKeyOverMixnet } from './fhe-key.mjs';

const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : fallback;
};
const cachePrefix = arg('cache', '.cache/nym/fhe-key-97');
const refresh = process.argv.includes('--refresh');
const log = (s) => console.log(`[${new Date().toISOString().slice(11, 19)}] ${s}`);

const t0 = Date.now();
log('bringing Nym tunnel up...');
await setupMixTunnel();
log(`tunnel ready in ${((Date.now() - t0) / 1000).toFixed(1)}s`);

const key = await getFheKeyOverMixnet({ mixFetch, cachePrefix, refresh, log });
log(`done in ${((Date.now() - t0) / 1000).toFixed(1)}s total (fromCache=${Boolean(key.fromCache)})`);
log(`public key ${key.publicKeyBytes.bytes.byteLength} B id=${key.publicKeyBytes.id}`);
log(`crs ${key.crsBytes.bytes.byteLength} B id=${key.crsBytes.id} capacity=${key.crsBytes.capacity}`);

await disconnectMixTunnel().catch(() => {});
process.exit(0);
