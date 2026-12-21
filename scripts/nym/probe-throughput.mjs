// Probe: does tunnel tuning (reply SURB counts, cover traffic off, tcp buffer) raise mixnet
// download throughput for the 4.57 MB CRS?
//   node scripts/nym/probe-throughput.mjs
import { setupMixTunnel, disconnectMixTunnel, mixFetch } from '@nymproject/mix-fetch';

const RELAYER = 'https://relayer.testnet.zama.org';
const t0 = Date.now();
const log = (...a) => console.log(`[+${((Date.now() - t0) / 1000).toFixed(1)}s]`, ...a);

log('setting up tunnel with tuned options...');
await setupMixTunnel({
  disableCoverTraffic: true,
  disablePoissonTraffic: true,
  openReplySurbs: 400,
  dataReplySurbs: 400,
  tcpBufferSize: 1024 * 1024,
});
log('tunnel ready');

const keyRes = await mixFetch(`${RELAYER}/v2/keyurl`, { signal: AbortSignal.timeout(90_000) });
const keyInfo = (await keyRes.json()).response;
const crsUrl = keyInfo.crs['2048'].urls[0];

async function ranged(start, end, label) {
  const t = Date.now();
  try {
    const res = await mixFetch(crsUrl, {
      headers: { range: `bytes=${start}-${end}` },
      signal: AbortSignal.timeout(240_000),
    });
    const buf = new Uint8Array(await res.arrayBuffer());
    const ms = Date.now() - t;
    log(`${label} ${start}-${end} status=${res.status} got=${buf.byteLength} in ${ms}ms = ${(buf.byteLength / 1024 / (ms / 1000)).toFixed(1)} KiB/s`);
    return buf;
  } catch (e) {
    log(`${label} ERROR after ${Date.now() - t}ms: ${e?.message}`);
    return null;
  }
}

await ranged(0, 1023, 'warm');
// 512 KiB in 8 x 64 KiB sequential chunks
let total = 0;
const tBatch = Date.now();
for (let i = 0; i < 8; i++) {
  const b = await ranged(i * 65536, i * 65536 + 65535, `seq64[${i}]`);
  if (b) total += b.byteLength;
}
const ms = Date.now() - tBatch;
log(`sequential 512 KiB: ${total} bytes in ${(ms / 1000).toFixed(1)}s = ${(total / 1024 / (ms / 1000)).toFixed(1)} KiB/s`);

// single 512 KiB ranged request
const tBig = Date.now();
const big = await ranged(0, 524287, 'big512');
if (big) log(`single 512 KiB: ${(big.byteLength / 1024 / ((Date.now() - tBig) / 1000)).toFixed(1)} KiB/s`);

await disconnectMixTunnel().catch(() => {});
log('done');
process.exit(0);
