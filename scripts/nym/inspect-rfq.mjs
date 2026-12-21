#!/usr/bin/env node
// Read-only inspector for the latest RFQs + wallets over a direct RPC (diagnostics, no mixnet).
//   node scripts/nym/inspect-rfq.mjs [rfqId]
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
const SOTTO_RFQ = '0x11168c4ba99335c0759b386f334cd4cbf471b48f';
const ESCROW = '0xcc71Dc20D89C3f6b2F514B57CE0F53b233b55730';
const ABI = JSON.parse(readFileSync('artifacts/contracts/SottoRFQ.sol/SottoRFQ.json', 'utf8')).abi;
const ESCROW_ABI = JSON.parse(readFileSync('artifacts/contracts/SottoEscrow.sol/SottoEscrow.json', 'utf8')).abi;

const pk = process.env.BSC_TESTNET_PRIVATE_KEY;
const owner = privateKeyToAccount(pk.startsWith('0x') ? pk : `0x${pk}`);
const wallets = JSON.parse(readFileSync('.sotto-wallets.json', 'utf8'));

const client = createPublicClient({ chain: bscTestnet, transport: http(RPC, { timeout: 30_000, retryCount: 2 }) });
const count = await client.readContract({ address: SOTTO_RFQ, abi: ABI, functionName: 'rfqCount' });
console.log(`RPC ${RPC}; block ${await client.getBlockNumber()}; rfqCount ${count}`);
const want = process.argv[2] !== undefined ? Number(process.argv[2]) : Number(count) - 1;
const DEPOSIT_STATES = ['None', 'Pending', 'Funded', 'Unfunded', 'Settled'];
for (let id = Math.max(0, want - 1); id < Number(count); id++) {
  const r = await client.readContract({ address: SOTTO_RFQ, abi: ABI, functionName: 'getRfq', args: [BigInt(id)] });
  const d = await client.readContract({ address: ESCROW, abi: ESCROW_ABI, functionName: 'getDeposit', args: [BigInt(id)] });
  const deposit = DEPOSIT_STATES[Number(d[3])] ?? String(d[3]);
  console.log(
    `rfq #${id}: buyer=${r.buyer} deadline=${new Date(Number(r.deadline) * 1000).toISOString()} bids=${r.bidCount} funding=${r.funding} closed=${r.closed} winnerIndex=${r.winnerIndex} deposit=${deposit}`,
  );
}
const accounts = [['owner', owner], ['buyer', privateKeyToAccount(wallets.buyer)]];
const names = ['A', 'B', 'C', 'D', 'E', 'F'];
wallets.sellers.forEach((sk, i) => accounts.push([`seller ${names[i] ?? i}`, privateKeyToAccount(sk)]));
for (const [name, acct] of accounts) {
  const [bal, nonce] = await Promise.all([
    client.getBalance({ address: acct.address }),
    client.getTransactionCount({ address: acct.address, blockTag: 'latest' }),
  ]);
  console.log(`${name} ${acct.address}: ${formatEther(bal)} tBNB nonce=${nonce}`);
}
process.exit(0);
