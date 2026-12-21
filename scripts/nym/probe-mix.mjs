// Nym mixnet probe: what is reachable through @nymproject/mix-fetch from this machine, and how fast?
import dc from 'node:diagnostics_channel';

const events = [];
dc.subscribe('net.client.socket', (msg) => {
  const s = msg?.socket ?? msg;
  events.push({ t: Date.now(), type: msg?.constructor?.name ?? typeof msg, keys: msg && typeof msg === 'object' ? Object.keys(msg).join(',') : '', host: s?.host ?? s?.servername ?? s?.remoteAddress ?? '', port: s?.port ?? s?.remotePort ?? '' });
});

const t0 = Date.now();
const stamp = () => `${((Date.now() - t0) / 1000).toFixed(1)}s`;

async function direct(url) {
  const t = Date.now();
  const r = await fetch(url, { signal: AbortSignal.timeout(15_000) });
  const text = await r.text();
  return { status: r.status, ms: Date.now() - t, body: text.slice(0, 120) };
}

console.log(`[${stamp()}] direct ipify…`);
try {
  console.log('direct  ->', JSON.stringify(await direct('https://api.ipify.org?format=json')));
} catch (e) {
  console.log('direct ERR', e.message);
}

let mix;
try {
  mix = await import('@nymproject/mix-fetch');
  console.log(`[${stamp()}] module loaded, exports:`, Object.keys(mix).join(','));
} catch (e) {
  console.log('IMPORT ERR', e);
  process.exit(1);
}

console.log(`[${stamp()}] setupMixTunnel()…`);
const tSetup = Date.now();
try {
  await mix.setupMixTunnel();
  console.log(`[${stamp()}] tunnel ready in ${((Date.now() - tSetup) / 1000).toFixed(1)}s state=`, JSON.stringify(await mix.getTunnelState().catch(() => null)));
} catch (e) {
  console.log(`[${stamp()}] tunnel FAILED:`, e?.message ?? e);
  process.exit(1);
}

for (const url of ['https://api.ipify.org?format=json', 'https://ifconfig.me/ip']) {
  for (let i = 0; i < 2; i++) {
    const t = Date.now();
    try {
      const r = await mix.mixFetch(url, { signal: AbortSignal.timeout(45_000) });
      const text = await r.text();
      console.log(`[${stamp()}] mix ${url} -> ${r.status} in ${Date.now() - t}ms: ${text.slice(0, 100)}`);
    } catch (e) {
      console.log(`[${stamp()}] mix ${url} ERR in ${Date.now() - t}ms: ${e?.message ?? e}`);
    }
  }
}

// RPC read over the mixnet through viem
const { createPublicClient, http } = await import('viem');
const { bscTestnet } = await import('viem/chains');
const client = createPublicClient({
  chain: bscTestnet,
  transport: http('https://bsc-testnet-rpc.publicnode.com', { fetchFn: mix.mixFetch, timeout: 60_000, retryCount: 0 }),
});
for (const call of ['blockNumber', 'chainId']) {
  const t = Date.now();
  try {
    const v = call === 'blockNumber' ? await client.getBlockNumber() : await client.getChainId();
    console.log(`[${stamp()}] viem get${call[0].toUpperCase() + call.slice(1)} -> ${v} in ${Date.now() - t}ms`);
  } catch (e) {
    console.log(`[${stamp()}] viem ${call} ERR in ${Date.now() - t}ms: ${e.shortMessage ?? e.message}`);
  }
}

console.log(`[${stamp()}] socket events: ${events.length}`);
for (const e of events.slice(0, 40)) console.log('  ', JSON.stringify(e));
await mix.disconnectMixTunnel().catch(() => {});
process.exit(0);
