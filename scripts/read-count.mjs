#!/usr/bin/env node
// Read FHECounter.getCount() and user-decrypt it with a hard timeout, to tell a slow relayer from a hang.
//   node scripts/read-count.mjs
import { existsSync, readFileSync } from 'node:fs';

import { ZamaSDK } from '@zama-fhe/sdk';
import { bscTestnet as bscFhe } from '@zama-fhe/sdk/chains';
import { node } from '@zama-fhe/sdk/node';
import { createConfig } from '@zama-fhe/sdk/viem';
import { createPublicClient, createWalletClient, http } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { bscTestnet } from 'viem/chains';

if (existsSync('.env')) {
  for (const line of readFileSync('.env', 'utf8').split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2];
  }
}

const RPC = process.env.BSC_TESTNET_RPC_URL ?? 'https://bsc-testnet-rpc.publicnode.com';
const PK = process.env.BSC_TESTNET_PRIVATE_KEY;
const address = readFileSync('.spike-address', 'utf8').trim();
const artifact = JSON.parse(readFileSync('artifacts/contracts/FHECounter.sol/FHECounter.json', 'utf8'));
const account = privateKeyToAccount(PK);
const chain = { ...bscFhe, network: RPC };
const publicClient = createPublicClient({ chain: bscTestnet, transport: http(RPC, { timeout: 20_000 }) });
const walletClient = createWalletClient({ account, chain: bscTestnet, transport: http(RPC, { timeout: 20_000 }) });
const sdk = new ZamaSDK(
  createConfig({ chains: [chain], publicClient, walletClient, relayers: { [chain.id]: node() } }),
);

const handle = await publicClient.readContract({ address, abi: artifact.abi, functionName: 'getCount' });
console.log(`counter ${address}`);
console.log(`handle  ${handle}`);

const t0 = Date.now();
try {
  const clear = await sdk.decryption.decryptValues([{ encryptedValue: handle, contractAddress: address }], {
    timeout: 60_000,
  });
  console.log(`value   ${clear[handle]}  (${typeof clear[handle]})  in ${Date.now() - t0} ms`);
} catch (e) {
  console.log(`✖ decrypt failed after ${Date.now() - t0} ms: ${e.code ?? e.name}: ${e.message}`);
  process.exit(1);
}
