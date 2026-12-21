#!/usr/bin/env node
// Print tBNB balance + nonce of the owner and every wallet in .sotto-wallets.json.
import { existsSync, readFileSync } from 'node:fs';
import { createPublicClient, formatEther, http } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { bscTestnet } from 'viem/chains';

if (existsSync('.env')) {
  for (const line of readFileSync('.env', 'utf8').split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2];
  }
}
const RPC = process.env.BSC_TESTNET_RPC_URL ?? 'https://bsc-testnet-rpc.publicnode.com';
const client = createPublicClient({ chain: bscTestnet, transport: http(RPC, { timeout: 20_000, retryCount: 2 }) });
const wallets = JSON.parse(readFileSync('.sotto-wallets.json', 'utf8'));
const names = ['A', 'B', 'C', 'D', 'E', 'F'];
const sellers = (wallets.sellers ?? []).map((pk, i) => [`seller ${names[i] ?? i}`, pk]);
const list = [['owner', process.env.BSC_TESTNET_PRIVATE_KEY], ['buyer', wallets.buyer], ...sellers];
for (const [name, pk] of list) {
  const a = privateKeyToAccount(pk.startsWith('0x') ? pk : `0x${pk}`);
  const [bal, nonce] = await Promise.all([client.getBalance({ address: a.address }), client.getTransactionCount({ address: a.address })]);
  console.log(`${name.padEnd(10)} ${a.address}  ${formatEther(bal)} tBNB  nonce ${nonce}`);
}
process.exit(0);
