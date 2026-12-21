import { readFileSync } from 'node:fs';
import { createPublicClient, createWalletClient, http } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { bscTestnet } from 'viem/chains';

for (const line of readFileSync('.env', 'utf8').split(/\r?\n/)) {
  const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
  if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2];
}
const owner = privateKeyToAccount(process.env.BSC_TESTNET_PRIVATE_KEY);
const rpc = process.argv[2];
const pc = createPublicClient({ chain: bscTestnet, transport: http(rpc, { timeout: 20_000, retryCount: 0 }) });
const wc = createWalletClient({ account: owner, chain: bscTestnet, transport: http(rpc, { timeout: 20_000, retryCount: 0 }) });
const t = Date.now();
let nonce = null;
try {
  nonce = await pc.getTransactionCount({ address: owner.address, blockTag: 'pending' });
  const gasPrice = await pc.getGasPrice();
  const hash = await wc.sendTransaction({ to: owner.address, value: 0n, account: owner, chain: bscTestnet, nonce, gas: 21_000n, gasPrice });
  console.log(rpc, 'ACCEPT', Date.now() - t, 'ms nonce', nonce, hash);
  const r = await pc.waitForTransactionReceipt({ hash, timeout: 90_000 });
  console.log('mined', r.status, r.blockNumber, Date.now() - t, 'ms');
} catch (e) {
  const parts = [];
  for (let c = e, d = 0; c && d < 5; d++, c = c.cause) parts.push(c.shortMessage ?? c.details ?? c.message);
  console.log(rpc, 'ERR', Date.now() - t, 'ms nonce', nonce, parts.join(' <- ').slice(0, 300));
}
process.exit(0);
