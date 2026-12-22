#!/usr/bin/env node
// Latency report: real Sotto flows on BSC testnet, direct vs through the Nym mixnet.
//   node scripts/nym/latency.mjs [--runs 5] [--flows rpc-read,relayer-decrypt,tx-submit,encrypt] [--save]
//
// Flows (all real calls against the live SottoRFQ deployment on BSC testnet):
//   rpc-read        viem readContract -> SottoRFQ.getRfq(0)
//   relayer-decrypt sdk.decryption.decryptPublicValues([winnerIdxHandle of RFQ #1])  (KMS public decrypt)
//   tx-submit       walletClient.sendTransaction, a 0-value self-transfer from the owner wallet (accept + receipt)
//   encrypt         sdk.encrypt, two euint64 inputs (price 40,000e6, days 30) for SottoRFQ as a seller
//
// Direct measurements run first in this process; then the Nym tunnel is brought up (setup time
// reported separately) and the same calls run with every request routed through the tunnel and
// global fetch fail-closed. The bypass detector is asserted clean at the end.
//
// Encrypt needs the Zama FHE public key + 4.57 MB CRS. The direct run lets the SDK download them;
// the mixnet run supplies the key fetched through the mixnet (scripts/nym/fhe-key.mjs), cached on
// disk after the first cold fetch so repeat runs do not pay the download again.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';

import { ZamaSDK } from '@zama-fhe/sdk';
import { bscTestnet as bscFhe } from '@zama-fhe/sdk/chains';
import { node } from '@zama-fhe/sdk/node';
import { createConfig } from '@zama-fhe/sdk/viem';
import { createPublicClient, createWalletClient, formatEther, formatUnits, http } from 'viem';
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
const RUNS = Number(arg('runs', '5'));
const FLOWS = arg('flows', 'rpc-read,relayer-decrypt,tx-submit,encrypt').split(',').map((s) => s.trim());
const KEY_CACHE = arg('key-cache', DEFAULT_KEY_CACHE);
const SAVE = process.argv.includes('--save');

const RPC = process.env.BSC_TESTNET_RPC_URL ?? 'https://bsc-testnet-rpc.publicnode.com';
const SOTTO_RFQ = '0x088a1c5d93a06fe43a28dfbf3b845d34e4a842d3';
const ABI = JSON.parse(readFileSync('artifacts/contracts/SottoRFQ.sol/SottoRFQ.json', 'utf8')).abi;
const PK = process.env.BSC_TESTNET_PRIVATE_KEY;
if (!PK) throw new Error('BSC_TESTNET_PRIVATE_KEY missing');
const wallets = JSON.parse(readFileSync('.sotto-wallets.json', 'utf8'));
const owner = privateKeyToAccount(PK);
const seller = privateKeyToAccount(wallets.sellers[0]);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
};
const p95 = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.max(0, Math.ceil(0.95 * s.length) - 1)];
};
const round = (x) => Math.round(x);

function makeSdk(transport, fheKey) {
  const publicClient = createPublicClient({ chain: bscTestnet, transport });
  const walletClient = createWalletClient({ account: seller, chain: bscTestnet, transport });
  // network: BSC RPC (mixnet in the second phase); keyVerification chain: Sepolia RPC (mixnet).
  const chain = withMixnetChain(bscFhe, RPC);
  const relayer = fheKey ? node({ fheEncryptionKey: asSdkKey(fheKey), timeout: 180_000 }) : node({ timeout: 180_000 });
  const sdk = new ZamaSDK(createConfig({ chains: [chain], publicClient, walletClient, relayers: { [chain.id]: relayer } }));
  return { sdk, publicClient };
}

// One 0-value self-transfer with every field pinned: nonce is tracked locally because
// publicnode's load-balanced backends can serve a stale pending nonce, which makes viem's own
// nonce lookup fail with "Transaction creation failed".
async function selfTransfer(walletClient, publicClient, account, state) {
  for (let attempt = 1; ; attempt++) {
    const nonce = state.nonce;
    const tSend = Date.now();
    let broadcast = false;
    try {
      const hash = await walletClient.sendTransaction({
        to: account.address,
        value: 0n,
        account,
        chain: bscTestnet,
        nonce,
        gas: 21_000n,
        gasPrice: state.gasPrice,
      });
      broadcast = true;
      state.nonce = nonce + 1;
      const acceptMs = Date.now() - tSend;
      const receipt = await publicClient.waitForTransactionReceipt({ hash, timeout: 120_000 });
      return `accept=${acceptMs}ms receipt=${receipt.status}/${receipt.blockNumber} nonce=${nonce}${attempt > 1 ? ` attempts=${attempt}` : ''}`;
    } catch (e) {
      const text = [e?.shortMessage, e?.details, e?.message].filter(Boolean).join(' <- ');
      // Retry only a pre-broadcast rejection (txpool full / rate limit). Once a hash exists the
      // nonce is already consumed; retrying would send a second transaction.
      // Match words, not a bare "429": a signed transaction hex or request id can contain 429.
      if (!broadcast && attempt < 6 && /txpool is full|rate limit|too many requests|429 too many/i.test(text)) {
        console.log(`      txpool busy (${text.slice(0, 120)}), retry ${attempt}/5 in ${3 * attempt}s`);
        await sleep(3000 * attempt);
        try {
          state.nonce = await publicClient.getTransactionCount({ address: account.address, blockTag: 'latest' });
        } catch {
          // keep the tracked nonce
        }
        continue;
      }
      try {
        state.nonce = await publicClient.getTransactionCount({ address: account.address, blockTag: 'pending' });
      } catch {
        // keep the tracked nonce
      }
      throw e;
    }
  }
}

const ENC_VALUES = [
  { type: 'euint64', value: 40_000_000_000n },
  { type: 'euint64', value: 30n },
];

const results = {}; // flow -> { direct: {ms:[], notes}, mixnet: {ms: [], notes} }
let txState = null; // { nonce, gasPrice } shared by both tx-submit phases

async function measure(flow, mode, make) {
  const slot = (results[flow] ??= { direct: { ms: [], notes: [] }, mixnet: { ms: [], notes: [] } })[mode];
  for (let i = 0; i < RUNS; i++) {
    const t = Date.now();
    try {
      const note = await make(i);
      const ms = Date.now() - t;
      slot.ms.push(ms);
      if (note) slot.notes.push(note);
      console.log(`  ${flow.padEnd(15)} ${mode.padEnd(6)} run ${i + 1}/${RUNS}  ${String(ms).padStart(6)} ms  ${note ?? ''}`);
    } catch (e) {
      const ms = Date.now() - t;
      const chain = [];
      for (let c = e, depth = 0; c && depth < 4; depth++, c = c.cause) {
        const part = c.shortMessage ?? c.details ?? c.message ?? String(c);
        if (part && !chain.includes(String(part).slice(0, 200))) chain.push(String(part).slice(0, 200));
      }
      console.log(`  ${flow.padEnd(15)} ${mode.padEnd(6)} run ${i + 1}/${RUNS}  ERROR ${ms} ms  ${chain.join(' <- ')}`);
      (slot.errorDetails ??= []).push(chain.join(' <- '));
      slot.errors = (slot.errors ?? 0) + 1;
    }
  }
}

// ---- DIRECT ----------------------------------------------------------------
console.log('\n== direct (no mixnet) ==');
const directTransport = http(RPC, { timeout: 30_000, retryCount: 1 });
const cachedKey = loadCachedFheKey(KEY_CACHE);
{
  const { sdk, publicClient } = makeSdk(directTransport, cachedKey);
  if (FLOWS.includes('rpc-read')) {
    await measure('rpc-read', 'direct', async () => {
      const v = await publicClient.readContract({ address: SOTTO_RFQ, abi: ABI, functionName: 'getRfq', args: [0n] });
      return `winner=${v.winnerIndex} bids=${v.bidCount}`;
    });
  }
  if (FLOWS.includes('relayer-decrypt')) {
    const view = await publicClient.readContract({ address: SOTTO_RFQ, abi: ABI, functionName: 'getRfq', args: [1n] });
    const handle = view.winnerIdxHandle;
    await measure('relayer-decrypt', 'direct', async () => {
      const pub = await sdk.decryption.decryptPublicValues([handle]);
      const v = Object.values(pub.clearValues)[0];
      return `winnerIndex=${String(v)}`;
    });
  }
  if (FLOWS.includes('tx-submit')) {
    const walletClient = createWalletClient({ account: owner, chain: bscTestnet, transport: directTransport });
    const bal = await publicClient.getBalance({ address: owner.address });
    txState = {
      nonce: await publicClient.getTransactionCount({ address: owner.address, blockTag: 'latest' }),
      gasPrice: await publicClient.getGasPrice(),
    };
    console.log(`  owner balance ${formatEther(bal)} tBNB nonce ${txState.nonce} gasPrice ${txState.gasPrice} wei`);
    await measure('tx-submit', 'direct', () => selfTransfer(walletClient, publicClient, owner, txState));
  }
  if (FLOWS.includes('encrypt')) {
    await measure('encrypt', 'direct', async () => {
      const enc = await sdk.encrypt({ values: ENC_VALUES, contractAddress: SOTTO_RFQ, userAddress: seller.address });
      return `handles=${enc.encryptedValues.length} key=${cachedKey ? 'disk' : 'sdk-direct'}`;
    });
  }
}

// ---- MIXNET ----------------------------------------------------------------
console.log('\n== mixnet (Nym) ==');
const app = await enterMixnetApp({ allowHosts: [...new Set([...ALLOWED_HOSTS, new URL(RPC).hostname])] });
// Only the encrypt flow needs the FHE key + CRS; do not trigger a cold download for other flows.
let mixKey = null;
if (FLOWS.includes('encrypt')) {
  mixKey = await getFheKeyOverMixnet({
    mixFetch: app.fetch,
    cachePrefix: KEY_CACHE,
    log: (s) => console.log(s),
  });
  console.log(`  FHE key for mixnet encrypt: ${mixKey.fromCache ? 'warm (disk cache, originally fetched over the mixnet)' : 'cold (fetched over the mixnet in this run)'}`);
}
{
  const nymTransport = app.transport(RPC);
  const { sdk, publicClient } = makeSdk(nymTransport, mixKey);
  if (FLOWS.includes('rpc-read')) {
    await measure('rpc-read', 'mixnet', async () => {
      const v = await publicClient.readContract({ address: SOTTO_RFQ, abi: ABI, functionName: 'getRfq', args: [0n] });
      return `winner=${v.winnerIndex} bids=${v.bidCount}`;
    });
  }
  if (FLOWS.includes('relayer-decrypt')) {
    const view = await publicClient.readContract({ address: SOTTO_RFQ, abi: ABI, functionName: 'getRfq', args: [1n] });
    const handle = view.winnerIdxHandle;
    await measure('relayer-decrypt', 'mixnet', async () => {
      const pub = await sdk.decryption.decryptPublicValues([handle]);
      const v = Object.values(pub.clearValues)[0];
      return `winnerIndex=${String(v)}`;
    });
  }
  if (FLOWS.includes('tx-submit')) {
    const walletClient = createWalletClient({ account: owner, chain: bscTestnet, transport: nymTransport });
    if (!txState) {
      txState = {
        nonce: await publicClient.getTransactionCount({ address: owner.address, blockTag: 'latest' }),
        gasPrice: await publicClient.getGasPrice(),
      };
    }
    await measure('tx-submit', 'mixnet', () => selfTransfer(walletClient, publicClient, owner, txState));
  }
  if (FLOWS.includes('encrypt')) {
    let first = true;
    await measure('encrypt', 'mixnet', async () => {
      const t = Date.now();
      const enc = await sdk.encrypt({ values: ENC_VALUES, contractAddress: SOTTO_RFQ, userAddress: seller.address });
      const ms = Date.now() - t;
      const tag = first ? 'cold client (first call verifies key on-chain) ' : 'warm client ';
      first = false;
      return `${tag}handles=${enc.encryptedValues.length} inner=${ms}ms`;
    });
  }
}

const summary = await app.close();
console.log(`\nbypass check: ${summary.bypasses === 0 ? 'CLEAN (0 bypasses)' : 'FAILED'} | setup endpoints: ${summary.setupEndpoints.join(', ')} | mixnet fetch calls: ${app.calls.length}`);

// ---- TABLE -----------------------------------------------------------------
const lines = [];
const say = (s = '') => {
  console.log(s);
  lines.push(s);
};
const coldSeconds = mixKey?.meta?.fetchSeconds ?? null;
say('');
say(`# Latency: direct vs Nym mixnet (${new Date().toISOString().slice(0, 10)}, ${RUNS} runs per cell)`);
say('');
say(`Tunnel setup: ${app.setupSeconds.toFixed(1)} s (once per process). Bypass detector: ${summary.bypasses === 0 ? 'clean' : 'FAILED'}.`);
say(`Mixnet calls during this run: ${app.calls.length}. Setup endpoints: ${summary.setupEndpoints.join(', ')}.`);
if (coldSeconds) say(`Cold FHE key + CRS fetch over the mixnet (70 ranged chunks): ${coldSeconds.toFixed(1)} s, recorded separately in \`fhe-key-cold.log\`.`);
say('');
say('| Flow | Direct median | Direct p95 | Mixnet median | Mixnet p95 | Ratio (median) |');
say('|---|---:|---:|---:|---:|---:|');
for (const flow of FLOWS) {
  const r = results[flow];
  if (!r) continue;
  const d = r.direct.ms;
  const m = r.mixnet.ms;
  const dm = d.length ? round(median(d)) : NaN;
  const dp = d.length ? round(p95(d)) : NaN;
  const mm = m.length ? round(median(m)) : NaN;
  const mp = m.length ? round(p95(m)) : NaN;
  say(`| ${flow} | ${dm} ms | ${dp} ms | ${mm} ms | ${mp} ms | ${d.length && m.length ? (mm / dm).toFixed(1) + 'x' : 'n/a'} |`);
}
say('');
for (const flow of FLOWS) {
  const r = results[flow];
  if (!r) continue;
  say(`- **${flow}** direct ms: [${r.direct.ms.join(', ')}] | mixnet ms: [${r.mixnet.ms.join(', ')}]${r.mixnet.errors || r.direct.errors ? ` | errors direct=${r.direct.errors ?? 0} mixnet=${r.mixnet.errors ?? 0}` : ''}`);
  if (flow === 'encrypt' && r.mixnet.notes.length) say(`  - mixnet notes: ${r.mixnet.notes.join(' | ')}`);
}

if (SAVE) {
  mkdirSync('evidence/nym', { recursive: true });
  const json = {
    at: new Date().toISOString(),
    runs: RUNS,
    tunnelSetupSeconds: app.setupSeconds,
    fheKeyOverMixnet: mixKey ? { fromCache: Boolean(mixKey.fromCache), meta: mixKey.meta ?? null } : null,
    detector: summary,
    blockedNonAllowlisted: app.blocked.length,
    results,
  };
  writeFileSync('evidence/nym/latency.json', JSON.stringify(json, null, 2) + '\n');
  let md = `# Latency report: direct vs Nym mixnet\n\n_Generated ${new Date().toISOString()} by \`node scripts/nym/latency.mjs --save\`_\n\n`;
  md += lines.join('\n') + '\n';
  writeFileSync('evidence/nym/latency.md', md);
  console.log('\nsaved evidence/nym/latency.json + evidence/nym/latency.md');
}
void formatUnits;
void sleep;
const incomplete = FLOWS.filter((f) => !results[f]?.direct?.ms?.length || !results[f]?.mixnet?.ms?.length);
const errored = FLOWS.filter((f) => (results[f]?.direct?.errors ?? 0) + (results[f]?.mixnet?.errors ?? 0) > 0);
const failed = incomplete.length > 0 || errored.length > 0 || summary.bypasses > 0;
if (failed) {
  console.error?.(`latency run incomplete: missing samples=[${incomplete.join(', ')}] errors=[${errored.join(', ')}] bypasses=${summary.bypasses}`);
  console.log(`latency run FAILED: missing samples=[${incomplete.join(', ')}] errors=[${errored.join(', ')}] bypasses=${summary.bypasses}`);
}
process.exit(failed ? 1 : 0);
