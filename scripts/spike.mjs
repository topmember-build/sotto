#!/usr/bin/env node
// Phase 0 gate — prove the full FHEVM lifecycle on BNB Smart Chain testnet (chain 97):
//   sdk.encrypt -> writeContract(increment) -> read handle -> sdk.decryption.decryptValues
//
// Usage:
//   node scripts/spike.mjs            # reuse .spike-address, or deploy if missing
//   node scripts/spike.mjs --deploy   # force a fresh deployment
//
// Requires a funded testnet key in .env (see .env.example).

import { existsSync, readFileSync, writeFileSync } from 'node:fs';

import { ZamaSDK } from '@zama-fhe/sdk';
import { bscTestnet as bscFhe } from '@zama-fhe/sdk/chains';
import { node } from '@zama-fhe/sdk/node';
import { createConfig } from '@zama-fhe/sdk/viem';
import { createPublicClient, createWalletClient, formatEther, http } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { bscTestnet } from 'viem/chains';

if (existsSync('.env')) {
  for (const line of readFileSync('.env', 'utf8').split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2];
  }
}

const RPC = process.env.BSC_TESTNET_RPC_URL ?? 'https://bsc-testnet.bnbchain.org';
const PK = process.env.BSC_TESTNET_PRIVATE_KEY;
if (!PK) {
  console.error('✖ BSC_TESTNET_PRIVATE_KEY missing — copy .env.example to .env first.');
  process.exit(1);
}

const ARTIFACT = 'artifacts/contracts/FHECounter.sol/FHECounter.json';
const ADDRESS_FILE = '.spike-address';
const step = (n, msg) => console.log(`\n[${n}/5] ${msg}`);

const account = privateKeyToAccount(PK);
const chain = { ...bscFhe, network: RPC };

const publicClient = createPublicClient({ chain: bscTestnet, transport: http(RPC) });
const walletClient = createWalletClient({ account, chain: bscTestnet, transport: http(RPC) });

console.log(`• chain   BSC testnet (97)  ${RPC}`);
console.log(`• account ${account.address}`);

const balance = await publicClient.getBalance({ address: account.address });
console.log(`• balance ${formatEther(balance)} tBNB`);

if (balance === 0n) {
  console.error(
    `\n✖ ${account.address} has no tBNB.\n` +
      `  Fund it at https://www.bnbchain.org/en/testnet-faucet (or https://faucets.chain.link/bnb-chain-testnet),\n` +
      `  then re-run: npm run spike`,
  );
  process.exit(1);
}

const artifact = JSON.parse(readFileSync(ARTIFACT, 'utf8'));
const abi = artifact.abi;

const sdk = new ZamaSDK(
  createConfig({
    chains: [chain],
    publicClient,
    walletClient,
    relayers: { [chain.id]: node() },
  }),
);

let address = process.env.COUNTER_ADDRESS ?? (existsSync(ADDRESS_FILE) ? readFileSync(ADDRESS_FILE, 'utf8').trim() : undefined);

if (!address || process.argv.includes('--deploy')) {
  step('0', 'Deploying FHECounter…');
  const txHash = await walletClient.deployContract({
    abi,
    bytecode: artifact.bytecode,
    args: [],
    account,
    chain: bscTestnet,
  });
  const receipt = await publicClient.waitForTransactionReceipt({ hash: txHash });
  address = receipt.contractAddress;
  writeFileSync(ADDRESS_FILE, address);
  console.log(`  deployed at ${address}`);
  console.log(`  https://testnet.bscscan.com/address/${address}`);
}

try {
  step('1a', 'Reading the current count (before)…');
  const beforeHandle = await publicClient.readContract({ address, abi, functionName: 'getCount' });
  const beforeClear = await sdk.decryption.decryptValues([{ encryptedValue: beforeHandle, contractAddress: address }]);
  const before = BigInt(beforeClear[beforeHandle]);
  console.log(`  ✓ before = ${before}`);

  step('1', 'Encrypting euint32(1) for the contract (relayer + KMS)…');
  const t0 = Date.now();
  const enc = await sdk.encrypt({
    values: [{ type: 'euint32', value: 1n }],
    contractAddress: address,
    userAddress: account.address,
  });
  console.log(`  ✓ handle ${enc.encryptedValues[0]}`);
  console.log(`  ✓ inputProof ${enc.inputProof.slice(0, 42)}…  (${Date.now() - t0} ms)`);

  step('2', 'Submitting increment(handle, inputProof)…');
  const txHash = await walletClient.writeContract({
    address,
    abi,
    functionName: 'increment',
    args: [enc.encryptedValues[0], enc.inputProof],
    account,
    chain: bscTestnet,
  });
  const receipt = await publicClient.waitForTransactionReceipt({ hash: txHash });
  console.log(`  ✓ tx ${txHash}  status=${receipt.status}  gasUsed=${receipt.gasUsed}`);
  console.log(`  https://testnet.bscscan.com/tx/${txHash}`);

  step('3', 'Reading the encrypted handle back from getCount()…');
  const handle = await publicClient.readContract({ address, abi, functionName: 'getCount' });
  console.log(`  ✓ handle ${handle}`);

  step('4', 'Decrypting as the authorized user (user-decrypt)…');
  const t1 = Date.now();
  const clear = await sdk.decryption.decryptValues([{ encryptedValue: handle, contractAddress: address }]);
  console.log(`  ✓ decrypted value = ${clear[handle]} (${typeof clear[handle]})  (${Date.now() - t1} ms)`);
  const after = BigInt(clear[handle]);

  step('5', 'Gate A');
  if (after !== before + 1n) {
    console.error(`  ✖ expected ${before + 1n}, got ${after}`);
    process.exit(1);
  }
  console.log(`  ✔ count went ${before} → ${after}`);
  console.log('  ✔ End-to-end FHEVM lifecycle works on BSC testnet.');
  console.log(`\nCounter: ${address}\nTx:      https://testnet.bscscan.com/tx/${txHash}\n`);
  process.exit(0); // the SDK keeps a keep-alive handle open; exit explicitly so pipelines flush
} catch (error) {
  console.error('\n✖ Spike failed:', error?.shortMessage ?? error?.message ?? error);
  if (error?.cause) console.error('  cause:', error.cause?.shortMessage ?? error.cause?.message ?? error.cause);
  process.exit(1);
}
