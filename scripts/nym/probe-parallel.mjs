// Probe: parallel ranged CRS chunks through the mixnet. Looking for a throughput sweet spot.
//   node scripts/nym/probe-parallel.mjs
import { setupMixTunnel, disconnectMixTunnel, mixFetch } from '@nymproject/mix-fetch';

const RELAYER = 'https://relayer.testnet.zama.org';
const t0 = Date.now();
const log = (...a) => console.log(`[+${((Date.now() - t0) / 1000).toFixed(1)}s]`, ...a);

log('setting up tunnel...');
await setupMixTunnel();
log('tunnel ready');

const keyRes = await mixFetch(`${RELAYER}/v2/keyurl`, { signal: AbortSignal.timeout(90_000) });
const keyInfo = (await keyRes.json()).response;
const crsUrl = keyInfo.crs['2048'].urls[0];

async function chunk(start, end) {
  const t = Date.now();
  const res = await mixFetch(crsUrl, {
    headers: { range: `bytes=${start}-${end}` },
    signal: AbortSignal.timeout(180_000),
  });
  const buf = new Uint8Array(await res.arrayBuffer());
  if (res.status !== 206 || buf.byteLength !== end - start + 1) {
    throw new Error(`bad chunk ${start}-${end}: status=${res.status} got=${buf.byteLength}`);
  }
  return { start, end, ms: Date.now() - t, bytes: buf };
}

async function batch(label, chunkSize, parallel, totalChunks) {
  const t = Date.now();
  let next = 0;
  let done = 0;
  let failed = 0;
  const worker = async () => {
    for (;;) {
      const i = next++;
      if (i >= totalChunks) return;
      const start = i * chunkSize;
      const end = Math.min(start + chunkSize - 1, 4_571_367);
      try {
        await chunk(start, end);
        done++;
      } catch (e) {
        failed++;
        log(`${label} chunk ${i} ERR ${e?.message}`);
      }
    }
  };
  await Promise.all(Array.from({ length: parallel }, worker));
  const ms = Date.now() - t;
  const bytes = Math.min(totalChunks * chunkSize, 4_571_367);
  log(`${label}: chunk=${(chunkSize / 1024).toFixed(0)}KiB parallel=${parallel} chunks=${totalChunks} -> ${done} ok, ${failed} fail, ${(bytes / 1024).toFixed(0)} KiB in ${(ms / 1000).toFixed(1)}s = ${(bytes / 1024 / (ms / 1000)).toFixed(1)} KiB/s`);
}

// warm the stream with a single small request
await chunk(0, 1023);
log('warmed');

await batch('A', 64 * 1024, 8, 8); // 512 KiB
await batch('B', 64 * 1024, 16, 16); // 1 MiB
await batch('C', 128 * 1024, 8, 8); // 1 MiB
await batch('D', 32 * 1024, 16, 16); // 512 KiB

await disconnectMixTunnel().catch(() => {});
log('done');
process.exit(0);
