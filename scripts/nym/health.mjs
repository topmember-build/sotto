// Tunnel health probe: setup time + three raw mixFetch GETs to an echo service.
//   node scripts/nym/health.mjs
import { setupMixTunnel, disconnectMixTunnel, mixFetch } from '@nymproject/mix-fetch';

const t0 = Date.now();
const log = (...a) => console.log(`[+${((Date.now() - t0) / 1000).toFixed(1)}s]`, ...a);
log('setting up tunnel...');
await setupMixTunnel();
log('tunnel ready');
for (let i = 1; i <= 3; i++) {
  const t = Date.now();
  try {
    const res = await mixFetch('https://api.ipify.org?format=json', { signal: AbortSignal.timeout(60_000) });
    const text = await res.text();
    log(`fetch ${i}: HTTP ${res.status} in ${Date.now() - t}ms ${text}`);
  } catch (e) {
    log(`fetch ${i}: ERROR in ${Date.now() - t}ms ${e?.message}`);
  }
}
await disconnectMixTunnel().catch(() => {});
log('done');
process.exit(0);
