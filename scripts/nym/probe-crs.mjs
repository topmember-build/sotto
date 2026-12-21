// Probe: how long does the Zama FHE key + 4.57 MB CRS take to download through the mixnet?
// Logs progress per chunk so a stall is visible instead of silent.
//   node scripts/nym/probe-crs.mjs
import { setupMixTunnel, disconnectMixTunnel, mixFetch } from '@nymproject/mix-fetch';

const RELAYER = 'https://relayer.testnet.zama.org';
const log = (...a) => console.log(`[+${((Date.now() - t0) / 1000).toFixed(1)}s]`, ...a);
const t0 = Date.now();

log('setting up tunnel...');
await setupMixTunnel();
log('tunnel ready');

const keyRes = await mixFetch(`${RELAYER}/v2/keyurl`, { signal: AbortSignal.timeout(90_000) });
const keyInfo = await keyRes.json();
log('keyurl status', keyRes.status, 'keys', Object.keys(keyInfo), JSON.stringify(keyInfo).slice(0, 300));

const fhe = keyInfo.fheKeyInfo ?? keyInfo;
const urls = [];
const walk = (o, path = '') => {
  if (!o || typeof o !== 'object') return;
  for (const [k, v] of Object.entries(o)) {
    if (typeof v === 'string' && /^https?:\/\//.test(v)) urls.push({ path: `${path}${k}`, url: v });
    else if (typeof v === 'object') walk(v, `${path}${k}.`);
  }
};
walk(keyInfo);
log('urls:', urls.map((u) => `${u.path} -> ${u.url.slice(0, 110)}`).join('\n         '));

async function timed(name, url, timeoutMs) {
  const t = Date.now();
  log(`GET ${name} ...`);
  try {
    const res = await mixFetch(url, { signal: AbortSignal.timeout(timeoutMs) });
    log(`${name} headers status=${res.status} len=${res.headers.get('content-length')} (+${Date.now() - t}ms)`);
    if (!res.body) {
      const buf = new Uint8Array(await res.arrayBuffer());
      log(`${name} done ${buf.byteLength} bytes in ${Date.now() - t}ms`);
      return buf.byteLength;
    }
    const reader = res.body.getReader();
    let total = 0;
    let lastLog = Date.now();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (Date.now() - lastLog > 5000) {
        lastLog = Date.now();
        log(`${name} progress ${(total / 1024).toFixed(0)} KiB elapsed ${((Date.now() - t) / 1000).toFixed(1)}s`);
      }
    }
    log(`${name} done ${total} bytes (${(total / 1024).toFixed(0)} KiB) in ${((Date.now() - t) / 1000).toFixed(1)}s`);
    return total;
  } catch (e) {
    log(`${name} ERROR after ${Date.now() - t}ms: ${e?.message ?? e}`);
    return -1;
  }
}

const pub = urls.find((u) => /public/i.test(u.path) || /PublicKey/i.test(u.url));
const crs = urls.find((u) => /crs/i.test(u.path) || /CRS/i.test(u.url));
if (pub) await timed('PublicKey', pub.url, 120_000);
if (crs) await timed('CRS', crs.url, 280_000);

await disconnectMixTunnel().catch(() => {});
log('done');
process.exit(0);
