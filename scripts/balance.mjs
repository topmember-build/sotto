#!/usr/bin/env node
// Quick liveness check for the spike wallet across several BSC testnet RPCs.
//   node scripts/balance.mjs [address]
import { createPublicClient, formatEther, http } from 'viem';
import { bscTestnet } from 'viem/chains';

const address = (process.argv[2] ?? '0x65D3c0ceB69eC5Df8a39D053CF703148c39cF227');
const RPCS = [
  'https://bsc-testnet.bnbchain.org',
  'https://bsc-testnet.publicnode.com',
  'https://bsc-testnet-rpc.publicnode.com',
];

console.log(`address ${address}`);
for (const url of RPCS) {
  const client = createPublicClient({ chain: bscTestnet, transport: http(url, { timeout: 10_000, retryCount: 0 }) });
  try {
    const [balance, nonce] = await Promise.all([
      client.getBalance({ address }),
      client.getTransactionCount({ address }),
    ]);
    console.log(`  ${url}\n    balance ${formatEther(balance)} tBNB   nonce ${nonce}`);
  } catch (e) {
    console.log(`  ${url}\n    ✖ ${e.shortMessage ?? e.message}`);
  }
}
