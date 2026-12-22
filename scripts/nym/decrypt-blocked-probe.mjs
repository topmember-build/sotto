#!/usr/bin/env node
// Diagnostic: what non-allowlisted URLs does the SDK's user decryption try?
//   node scripts/nym/decrypt-blocked-probe.mjs
// Enters the mixnet app phase, runs one allowed user decryption (buyer reads the winning price
// of RFQ #3) and one denied one (owner reads it), and prints every ClearnetBlockedError recorded.
import { existsSync, readFileSync } from 'node:fs';

import { ZamaSDK } from '@zama-fhe/sdk';
import { bscTestnet as bscFhe } from '@zama-fhe/sdk/chains';
import { node } from '@zama-fhe/sdk/node';
import { createConfig } from '@zama-fhe/sdk/viem';
import { mixFetch } from '@nymproject/mix-fetch';
import { createPublicClient, createWalletClient } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { bscTestnet } from 'viem/chains';

import { asSdkKey, DEFAULT_KEY_CACHE, getFheKeyOverMixnet } from './fhe-key.mjs';
import { ALLOWED_HOSTS, enterMixnetApp, withMixnetChain } from './transport.mjs';

if (existsSync('.env')) {
  for (const line of readFileSync('.env', 'utf8').split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2];
  }
}
const RPC = process.env.BSC_TESTNET_RPC_URL ?? 'https://bsc-testnet-rpc.publicnode.com';
const SOTTO_RFQ = '0x088a1c5d93a06fe43a28dfbf3b845d34e4a842d3';
const RFQ_ID = 3n;
const ABI = JSON.parse(readFileSync('artifacts/contracts/SottoRFQ.sol/SottoRFQ.json', 'utf8')).abi;
const wallets = JSON.parse(readFileSync('.sotto-wallets.json', 'utf8'));
const t0 = Date.now();
const log = (s) => console.log(`[+${((Date.now() - t0) / 1000).toFixed(1)}s] ${s}`);

const app = await enterMixnetApp({ allowHosts: [...new Set([...ALLOWED_HOSTS, new URL(RPC).hostname])], quiet: true });
log(`tunnel ready in ${app.setupSeconds.toFixed(1)}s`);
const mixKey = await getFheKeyOverMixnet({ mixFetch, cachePrefix: DEFAULT_KEY_CACHE, log: (s) => log(s.trim()) });
const transport = app.transport(RPC);
const publicClient = createPublicClient({ chain: bscTestnet, transport });
const chain = withMixnetChain(bscFhe, RPC);

const mk = (name, pk) => {
  const account = privateKeyToAccount(pk);
  const walletClient = createWalletClient({ account, chain: bscTestnet, transport });
  const sdk = new ZamaSDK(
    createConfig({
      chains: [chain],
      publicClient,
      walletClient,
      relayers: { [chain.id]: node({ fheEncryptionKey: asSdkKey(mixKey), timeout: 180_000 }) },
    }),
  );
  return { name, account, sdk };
};
const buyer = mk('buyer', wallets.buyer);
const owner = mk('owner', process.env.BSC_TESTNET_PRIVATE_KEY);

let seen = 0;
const report = (label) => {
  const fresh = app.blocked.slice(seen);
  seen = app.blocked.length;
  log(`${label}: +${fresh.length} blocked, ${app.calls.length} mixnet calls so far`);
  for (const b of fresh) log(`    BLOCKED ${b.url} (${b.message.slice(0, 150)})`);
};

const handle = await publicClient.readContract({ address: SOTTO_RFQ, abi: ABI, functionName: 'winnerPriceHandle', args: [RFQ_ID] });
log(`winnerPriceHandle RFQ #${RFQ_ID} = ${handle}`);

for (const [label, w] of [
  ['buyer (allowed)', buyer],
  ['owner (denied)', owner],
]) {
  const t = Date.now();
  try {
    const clear = await w.sdk.decryption.decryptValues([{ encryptedValue: handle, contractAddress: SOTTO_RFQ }]);
    log(`${label}: ok in ${Date.now() - t}ms -> ${String(clear[handle])}`);
  } catch (e) {
    log(`${label}: ERROR in ${Date.now() - t}ms ${(e?.code ?? e?.name ?? '')} ${(e?.shortMessage ?? e?.message ?? String(e)).slice(0, 160)}`);
  }
  report(label);
}

const summary = await app.close({ assert: false });
log(`detector: bypasses=${summary.bypasses} appSockets=${summary.appSockets}; blocked total=${app.blocked.length}; mixnet calls=${app.calls.length}`);
process.exit(summary.bypasses === 0 ? 0 : 1);
