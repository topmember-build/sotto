#!/usr/bin/env node
// Focused probe: is sdk.encrypt stalling on the relayer, the Sepolia key check, or the mixnet?
//   NYM_TRACE=1 node scripts/nym/encrypt-probe.mjs [--timeout 240] [--skip-direct]
// Runs one direct encrypt (no tunnel) first as a control, then one encrypt through the mixnet
// with a hard wall-clock timeout and a trace of every fetch the SDK makes.
import { existsSync, readFileSync } from 'node:fs';

import { ZamaSDK } from '@zama-fhe/sdk';
import { bscTestnet as bscFhe } from '@zama-fhe/sdk/chains';
import { node } from '@zama-fhe/sdk/node';
import { createConfig } from '@zama-fhe/sdk/viem';
import { mixFetch } from '@nymproject/mix-fetch';
import { createPublicClient, createWalletClient, http } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { bscTestnet } from 'viem/chains';

import { asSdkKey, DEFAULT_KEY_CACHE, getFheKeyOverMixnet, loadCachedFheKey } from './fhe-key.mjs';
import { ALLOWED_HOSTS, enterMixnetApp, withMixnetChain } from './transport.mjs';

if (existsSync('.env')) {
  for (const line of readFileSync('.env', 'utf8').split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2];
  }
}
const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : fallback;
};
const TIMEOUT_MS = Number(arg('timeout', '240')) * 1000;
const SKIP_DIRECT = process.argv.includes('--skip-direct');
const RPC = process.env.BSC_TESTNET_RPC_URL ?? 'https://bsc-testnet-rpc.publicnode.com';
const SOTTO_RFQ = '0x088a1c5d93a06fe43a28dfbf3b845d34e4a842d3';
const wallets = JSON.parse(readFileSync('.sotto-wallets.json', 'utf8'));
const seller = privateKeyToAccount(wallets.sellers[0]);
const VALUES = [
  { type: 'euint64', value: 40_000_000_000n },
  { type: 'euint64', value: 30n },
];
const t0 = Date.now();
const log = (s) => console.log(`[+${((Date.now() - t0) / 1000).toFixed(1)}s] ${s}`);

function makeSdk(transport, key) {
  const publicClient = createPublicClient({ chain: bscTestnet, transport });
  const walletClient = createWalletClient({ account: seller, chain: bscTestnet, transport });
  const chain = withMixnetChain(bscFhe, RPC);
  const relayer = key ? node({ fheEncryptionKey: asSdkKey(key), timeout: 120_000 }) : node({ timeout: 120_000 });
  return new ZamaSDK(createConfig({ chains: [chain], publicClient, walletClient, relayers: { [chain.id]: relayer } }));
}

async function timedEncrypt(label, sdk, ms) {
  const t = Date.now();
  const run = sdk
    .encrypt({ values: VALUES, contractAddress: SOTTO_RFQ, userAddress: seller.address })
    .then((enc) => ({ ok: true, enc }))
    .catch((e) => ({ ok: false, e }));
  let timer;
  const timeout = new Promise((resolve) => {
    timer = setTimeout(() => resolve({ timeout: true }), ms);
  });
  const r = await Promise.race([run, timeout]);
  clearTimeout(timer);
  const elapsed = Date.now() - t;
  if (r.ok) log(`${label}: OK in ${elapsed}ms handles=${r.enc.encryptedValues.join(',')}`);
  else if (r.timeout) log(`${label}: TIMEOUT after ${elapsed}ms (no answer, promise still pending)`);
  else {
    const parts = [];
    for (let c = r.e, d = 0; c && d < 4; d++, c = c.cause) parts.push(c.shortMessage ?? c.details ?? c.message ?? String(c));
    log(`${label}: ERROR in ${elapsed}ms ${parts.join(' <- ').slice(0, 600)}`);
  }
  return r;
}

const cachedKey = loadCachedFheKey(DEFAULT_KEY_CACHE);
log(`cached key: ${cachedKey ? 'yes' : 'no'}; RPC ${RPC}`);

if (!SKIP_DIRECT) {
  log('direct control: sdk.encrypt without the mixnet');
  const directTransport = http(RPC, { timeout: 30_000, retryCount: 1 });
  const directSdk = makeSdk(directTransport, cachedKey);
  await timedEncrypt('direct encrypt', directSdk, 90_000);
}

log('bringing up the mixnet tunnel');
const app = await enterMixnetApp({ allowHosts: [...new Set([...ALLOWED_HOSTS, new URL(RPC).hostname])], quiet: true });
log(`tunnel ready in ${app.setupSeconds.toFixed(1)}s`);
const mixKey = await getFheKeyOverMixnet({ mixFetch, cachePrefix: DEFAULT_KEY_CACHE, log: (s) => log(s) });
const nymTransport = app.transport(RPC);
const sdk = makeSdk(nymTransport, mixKey);
const before = app.calls.length;

log(`mixnet encrypt (timeout ${TIMEOUT_MS / 1000}s)`);
const r = await timedEncrypt('mixnet encrypt', sdk, TIMEOUT_MS);

const calls = app.calls.slice(before);
log(`fetch calls made during mixnet encrypt: ${calls.length}`);
const byHost = {};
for (const c of calls) {
  const k = `${c.method} ${c.host}${c.path.split('/').slice(0, 3).join('/')}`;
  byHost[k] = (byHost[k] ?? 0) + 1;
}
for (const [k, n] of Object.entries(byHost)) log(`  ${String(n).padStart(3)} x ${k}`);

let summary = null;
try {
  summary = await Promise.race([app.close({ assert: false }), new Promise((res) => setTimeout(() => res(null), 15_000))]);
} catch (e) {
  log(`close error: ${e?.message ?? e}`);
}
log(summary ? `detector: bypasses=${summary.bypasses} appSockets=${summary.appSockets}` : 'detector: close did not finish in 15s');
process.exit(r.ok && summary && summary.bypasses === 0 ? 0 : 1);
