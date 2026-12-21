// Probe: can the 4.57 MB CRS be pulled through the mixnet in ranged chunks?
//   node scripts/nym/probe-ranges.mjs
import { setupMixTunnel, disconnectMixTunnel, mixFetch } from '@nymproject/mix-fetch';

const RELAYER = 'https://relayer.testnet.zama.org';
const t0 = Date.now();
const log = (...a) => console.log(`[+${((Date.now() - t0) / 1000).toFixed(1)}s]`, ...a);

log('setting up tunnel...');
await setupMixTunnel();
log('tunnel ready');

const keyRes = await mixFetch(`${RELAYER}/v2/keyurl`, { signal: AbortSignal.timeout(90_000) });
const keyInfo = (await keyRes.json()).response;
const pubUrl = keyInfo.fheKeyInfo[0].fhePublicKey.urls[0];
const crsUrl = keyInfo.crs['2048'].urls[0];
log('pubUrl', pubUrl.slice(0, 100));
log('crsUrl', crsUrl.slice(0, 100));

// HEAD first
try {
  const head = await mixFetch(crsUrl, { method: 'HEAD', signal: AbortSignal.timeout(60_000) });
  log('HEAD', head.status, 'len', head.headers.get('content-length'), 'accept-ranges', head.headers.get('accept-ranges'), 'etag', head.headers.get('etag'));
} catch (e) {
  log('HEAD ERR', e?.message);
}

const ranges = [
  [0, 65535],
  [65536, 131071],
  [2_000_000, 2_065_535],
  [4_000_000, 4_063_999],
  [4_500_000, 4_571_367],
];
for (const [start, end] of ranges) {
  const t = Date.now();
  try {
    const res = await mixFetch(crsUrl, {
      headers: { range: `bytes=${start}-${end}` },
      signal: AbortSignal.timeout(90_000),
    });
    const buf = new Uint8Array(await res.arrayBuffer());
    log(`range ${start}-${end} status=${res.status} got=${buf.byteLength} content-range=${res.headers.get('content-range')} in ${Date.now() - t}ms`);
  } catch (e) {
    log(`range ${start}-${end} ERROR after ${Date.now() - t}ms: ${e?.message}`);
  }
}

// Now try a larger range: 512 KiB then 1 MiB
for (const size of [512 * 1024, 1024 * 1024]) {
  const t = Date.now();
  try {
    const res = await mixFetch(crsUrl, {
      headers: { range: `bytes=0-${size - 1}` },
      signal: AbortSignal.timeout(150_000),
    });
    const buf = new Uint8Array(await res.arrayBuffer());
    log(`range 0-${size - 1} status=${res.status} got=${buf.byteLength} in ${Date.now() - t}ms (${(buf.byteLength / 1024 / ((Date.now() - t) / 1000)).toFixed(1)} KiB/s)`);
  } catch (e) {
    log(`range 0-${size - 1} ERROR after ${Date.now() - t}ms: ${e?.message}`);
  }
}

await disconnectMixTunnel().catch(() => {});
log('done');
process.exit(0);
