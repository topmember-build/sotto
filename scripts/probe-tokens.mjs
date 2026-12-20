#!/usr/bin/env node
// Read-only probe of the BSC testnet settlement assets used by Sotto.
//   node scripts/probe-tokens.mjs
// Confirms symbol / decimals / underlying for USDCMock and its ERC-7984 wrapper cUSDCMock.

import { createPublicClient, http, parseAbi } from 'viem';
import { bscTestnet } from 'viem/chains';

const RPC = process.env.BSC_TESTNET_RPC_URL ?? 'https://bsc-testnet.bnbchain.org';
const client = createPublicClient({ chain: bscTestnet, transport: http(RPC) });

const TOKENS = {
  USDCMock: '0xF468c93b4F9c5Fc72698d0674B7C5c61ceD124DC',
  cUSDCMock: '0xbD875FBC6048461f703691793049Da082CeF9e78',
};

const erc20Abi = parseAbi([
  'function name() view returns (string)',
  'function symbol() view returns (string)',
  'function decimals() view returns (uint8)',
  'function totalSupply() view returns (uint256)',
]);
const wrapperAbi = parseAbi([
  'function underlying() view returns (address)',
  'function asset() view returns (address)',
  'function invRate() view returns (uint256)',
]);

for (const [label, address] of Object.entries(TOKENS)) {
  console.log(`\n${label}  ${address}`);
  for (const fn of ['name', 'symbol', 'decimals', 'totalSupply']) {
    try {
      const v = await client.readContract({ address, abi: erc20Abi, functionName: fn });
      console.log(`  ${fn.padEnd(12)} ${v}`);
    } catch (e) {
      console.log(`  ${fn.padEnd(12)} ✖ ${String(e.shortMessage ?? e.message).split('\n')[0]}`);
    }
  }
  for (const fn of ['underlying', 'asset']) {
    try {
      const v = await client.readContract({ address, abi: wrapperAbi, functionName: fn });
      console.log(`  ${fn.padEnd(12)} ${v}`);
    } catch {
      /* not a wrapper function on this token */
    }
  }
  const code = await client.getCode({ address });
  console.log(`  bytecode     ${code ? `${(code.length - 2) / 2} bytes` : 'NONE'}`);
}
