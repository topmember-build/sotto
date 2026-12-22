// Focused diagnostic: tx submit + sdk.encrypt over the mixnet, with full error detail.
import { readFileSync } from 'node:fs';

import { ZamaSDK } from '@zama-fhe/sdk';
import { bscTestnet as bscFhe } from '@zama-fhe/sdk/chains';
import { node } from '@zama-fhe/sdk/node';
import { createConfig } from '@zama-fhe/sdk/viem';
import { mixFetch } from '@nymproject/mix-fetch';
import { createPublicClient, createWalletClient, numberToHex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { bscTestnet } from 'viem/chains';

import { asSdkKey, DEFAULT_KEY_CACHE, getFheKeyOverMixnet } from './fhe-key.mjs';
import { ALLOWED_HOSTS, enterMixnetApp, withMixnetChain } from './transport.mjs';

for (const line of readFileSync('.env', 'utf8').split(/\r?\n/)) {
  const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
  if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2];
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
  for (let depth = 0; cur && depth < 6; depth++) {
    const bits = [`name=${cur.name}`, cur.shortMessage ? `short=${cur.shortMessage}` : null, cur.details ? `details=${String(cur.details).slice(0, 400)}` : null, cur.code !== undefined ? `code=${cur.code}` : null, cur.status !== undefined ? `status=${cur.status}` : null]
      .filter(Boolean)
      .join(' | ');
    console.log(`  [${depth}] ${bits}`);
    if (cur.metaMessages) console.log(`      meta=${JSON.stringify(cur.metaMessages).slice(0, 700)}`);
    if (!cur.shortMessage && !cur.details) console.log(`      message=${String(cur.message ?? cur).slice(0, 500)}`);
    cur = cur.cause;
  }
}

const app = await enterMixnetApp({ allowHosts: [...new Set([...ALLOWED_HOSTS, new URL(RPC).hostname])] });
console.log('TUNNEL READY', app.setupSeconds.toFixed(1));
const key = await getFheKeyOverMixnet({ mixFetch, cachePrefix: DEFAULT_KEY_CACHE, log: (s) => console.log(s) });

const transport = app.transport(RPC);
const publicClient = createPublicClient({ chain: bscTestnet, transport });
const walletClient = createWalletClient({ account: seller, chain: bscTestnet, transport });
const ownerWallet = createWalletClient({ account: owner, chain: bscTestnet, transport });
const chain = withMixnetChain(bscFhe, RPC);
const sdk = new ZamaSDK(createConfig({ chains: [chain], publicClient, walletClient, relayers: { [chain.id]: node({ fheEncryptionKey: asSdkKey(key) }) } }));

console.log('\n--- walletClient.sendTransaction over mixnet ---');
{
  const t = Date.now();
  try {
    const nonce = await publicClient.getTransactionCount({ address: owner.address, blockTag: 'latest' });
    const gasPrice = await publicClient.getGasPrice();
    const hash = await ownerWallet.sendTransaction({ to: owner.address, value: 0n, account: owner, chain: bscTestnet, nonce, gas: 21_000n, gasPrice });
    console.log(`  send ok in ${Date.now() - t}ms: ${hash}`);
    const r = await publicClient.waitForTransactionReceipt({ hash, timeout: 120_000 });
    console.log(`  receipt ${r.status} block ${r.blockNumber}`);
  } catch (e) {
    console.log(`  send FAILED in ${Date.now() - t}ms`);
    dump('sendTransaction', e);
  }
}

console.log('\n--- sdk.encrypt over mixnet ---');
{
  const t = Date.now();
  try {
    const enc = await sdk.encrypt({
      values: [
        { type: 'euint64', value: 40_000_000_000n },
        { type: 'euint64', value: 30n },
      ],
      contractAddress: SOTTO_RFQ,
      userAddress: seller.address,
    });
    console.log(`  encrypt ok in ${Date.now() - t}ms handles=${enc.encryptedValues.join(',')}`);
  } catch (e) {
    console.log(`  encrypt FAILED in ${Date.now() - t}ms`);
    dump('encrypt', e);
  }
}

console.log('\n--- calls through mixnet wrapper ---');
for (const c of app.calls) console.log(`  ${new Date(c.at).toISOString().slice(11, 23)} ${c.method} ${c.host}${c.path}`);
console.log('blocked:', JSON.stringify(app.blocked));
const summary = await app.close({ assert: false });
console.log('detector:', JSON.stringify(summary));
process.exit(summary.bypasses === 0 ? 0 : 1);
