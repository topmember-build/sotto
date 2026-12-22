// Debug: find out why sdk.encrypt and walletClient.sendTransaction fail over the mixnet.
import { readFileSync } from 'node:fs';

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

if (true) {
  for (const line of readFileSync('.env', 'utf8').split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2];
  }
}
const RPC = process.env.BSC_TESTNET_RPC_URL ?? 'https://bsc-testnet-rpc.publicnode.com';
const SOTTO_RFQ = '0x088a1c5d93a06fe43a28dfbf3b845d34e4a842d3';
const PK = process.env.BSC_TESTNET_PRIVATE_KEY;
const wallets = JSON.parse(readFileSync('.sotto-wallets.json', 'utf8'));
const owner = privateKeyToAccount(PK);
const seller = privateKeyToAccount(wallets.sellers[0]);

function dump(label, e) {
  console.log(`\n### ${label}`);
  let cur = e;
  let depth = 0;
  while (cur && depth < 6) {
    console.log(`  [${depth}] name=${cur.name} message=${String(cur.message ?? cur).slice(0, 600)}`);
    if (cur.shortMessage) console.log(`      shortMessage=${cur.shortMessage}`);
    if (cur.details) console.log(`      details=${cur.details}`);
    if (cur.code !== undefined) console.log(`      code=${cur.code}`);
    if (cur.metaMessages) console.log(`      meta=${JSON.stringify(cur.metaMessages).slice(0, 500)}`);
    if (cur.url) console.log(`      url=${cur.url} status=${cur.status}`);
    cur = cur.cause;
    depth++;
  }
  console.log('  stack:', String(e?.stack ?? '').split('\n').slice(0, 6).join('\n         '));
}

const app = await enterMixnetApp({
  allowHosts: [...new Set([...ALLOWED_HOSTS, new URL(RPC).hostname])],
});
const key = await getFheKeyOverMixnet({ mixFetch: app.fetch, cachePrefix: DEFAULT_KEY_CACHE, log: (s) => console.log(s) });

const transport = app.transport(RPC);
const publicClient = createPublicClient({ chain: bscTestnet, transport });
const walletClient = createWalletClient({ account: seller, chain: bscTestnet, transport });
const chain = withMixnetChain(bscFhe, RPC);
console.log('chain.fhevm', JSON.stringify(chain.fhevm ?? null));
console.log('chain.id', chain.id, 'network', chain.network);
const sdk = new ZamaSDK(createConfig({ chains: [chain], publicClient, walletClient, relayers: { [chain.id]: node({ fheEncryptionKey: asSdkKey(key) }) } }));

// 1. read
try {
  const c = await publicClient.getChainId();
  console.log('getChainId ok', c);
} catch (e) {
  dump('getChainId', e);
}

// 2. encrypt
try {
  const enc = await sdk.encrypt({
    values: [
      { type: 'euint64', value: 40_000_000_000n },
      { type: 'euint64', value: 30n },
    ],
    contractAddress: SOTTO_RFQ,
    userAddress: seller.address,
  });
  console.log('encrypt ok handles', enc.encryptedValues);
} catch (e) {
  dump('encrypt', e);
}

// 3. tx submit
try {
  const wc = createWalletClient({ account: owner, chain: bscTestnet, transport });
  const hash = await wc.sendTransaction({ to: owner.address, value: 0n, account: owner, chain: bscTestnet });
  console.log('sendTransaction ok', hash);
  const r = await publicClient.waitForTransactionReceipt({ hash, timeout: 120_000 });
  console.log('receipt', r.status, r.blockNumber);
} catch (e) {
  dump('sendTransaction', e);
}

console.log('\ncalls made via mixnet:', app.calls.length);
for (const c of app.calls.slice(-25)) console.log('  call', c.method, c.host, c.path);
console.log('blocked:', JSON.stringify(app.blocked));
const summary = await app.close({ assert: false });
console.log('detector', JSON.stringify(summary));
process.exit(summary.bypasses === 0 ? 0 : 1);
