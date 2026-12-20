#!/usr/bin/env node
// What can the live cUSDCMock wrapper actually do? Reads its EIP-1167 implementation
// and probes which ERC-7984 selectors exist in the implementation bytecode.
//   node scripts/probe-wrapper.mjs
import { createPublicClient, http, keccak256, toHex, parseAbi } from 'viem';
import { bscTestnet } from 'viem/chains';

const CUSDCMOCK = '0xbD875FBC6048461f703691793049Da082CeF9e78';
const client = createPublicClient({ chain: bscTestnet, transport: http(process.env.BSC_TESTNET_RPC_URL ?? 'https://bsc-testnet-rpc.publicnode.com') });

const code = await client.getCode({ address: CUSDCMOCK });
console.log(`cUSDCMock code (${(code.length - 2) / 2} bytes): ${code}`);

// ERC-1967 implementation slot: 0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc
const ERC1967_IMPL_SLOT = '0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc';
const slot = await client.getStorageAt({ address: CUSDCMOCK, slot: ERC1967_IMPL_SLOT });
if (!slot || /^0x0+$/.test(slot)) {
  console.log('no ERC-1967 implementation slot');
  process.exit(0);
}
const impl = `0x${slot.slice(-40)}`;
console.log(`implementation: ${impl}`);
const implCode = (await client.getCode({ address: impl })).toLowerCase();
console.log(`implementation code: ${(implCode.length - 2) / 2} bytes`);

const candidates = [
  // ERC-7984 core
  'confidentialTransfer(address,bytes32)',
  'confidentialTransfer(address,bytes32,bytes)',
  'confidentialTransferAndCall(address,bytes32,bytes)',
  'confidentialTransferFrom(address,address,bytes32)',
  'confidentialTransferFromAndCall(address,address,bytes32,bytes)',
  'confidentialBalanceOf(address)',
  'confidentialTotalSupply()',
  'setOperator(address,uint48)',
  'isOperator(address,address)',
  'name()', 'symbol()', 'decimals()', 'totalSupply()', 'balanceOf(address)',
  'underlying()', 'asset()',
  'wrap(address,uint256)', 'unwrap(address,uint256)', 'unwrap(address,uint256,bytes)',
  'finalizeUnwrap(bytes32,uint64,bytes)',
  'rate()', 'invRate()',
  'supportsInterface(bytes4)',
  'onConfidentialTransferReceived(address,address,bytes32,bytes)',
  'mint(address,uint256)', 'burn(uint256)', 'burn(address,uint256)',
  'transfer(address,uint256)', 'approve(address,uint256)', 'transferAndCall(address,uint256)', 'transferAndCall(address,uint256,bytes)',
];
for (const sig of candidates) {
  const sel = keccak256(toHex(sig)).slice(2, 10);
  console.log(`${implCode.includes(sel) ? 'FOUND ' : 'absent'}  0x${sel}  ${sig}`);
}

// Also read a couple of public getters that the implementation might expose
const erc20 = parseAbi(['function name() view returns (string)', 'function symbol() view returns (string)']);
for (const fn of ['name', 'symbol']) {
  try {
    console.log(`impl ${fn}: ${await client.readContract({ address: impl, abi: erc20, functionName: fn })}`);
  } catch {
    /* not overridden in the implementation */
  }
}
