import { SOTTO_ESCROW_ABI, SOTTO_RFQ_ABI } from './abi';

export { SOTTO_ESCROW_ABI, SOTTO_RFQ_ABI };

export const CHAIN_ID = 97;
export const CHAIN_ID_HEX = '0x61';
export const RPC_URL = process.env.NEXT_PUBLIC_RPC_URL ?? 'https://bsc-testnet-rpc.publicnode.com';
export const EXPLORER = 'https://testnet.bscscan.com';

/** SottoRFQ(cUSDCMock), deployed 2026-12-20 on BSC testnet (see sotto-spike/STATUS.md). */
export const SOTTO_RFQ = (process.env.NEXT_PUBLIC_SOTTO_RFQ ?? '0x088a1c5d93a06fe43a28dfbf3b845d34e4a842d3') as `0x${string}`;
export const SOTTO_ESCROW = (process.env.NEXT_PUBLIC_SOTTO_ESCROW ?? '0x6cE3f44522c5d0800ce3F209615ffb6Dab9c3dBE') as `0x${string}`;

/** BSC testnet settlement assets (verified on-chain in Phase 0). */
export const USDCMOCK = '0xF468c93b4F9c5Fc72698d0674B7C5c61ceD124DC' as const;
export const CUSDCMOCK = '0xbD875FBC6048461f703691793049Da082CeF9e78' as const;

/** Platform operator wallet (deployer). Has no special decryption or withdrawal rights, by design. */
export const OWNER = '0x65D3c0ceB69eC5Df8a39D053CF703148c39cF227' as const;

/** A wallet with no relationship to any RFQ, used in the ACL truth table. */
export const STRANGER = '0x000000000000000000000000000000000000dEaD' as const;

export const MAX_UINT48 = (1n << 48n) - 1n;
export const MAX_BIDS = 6;
export const NO_WINNER = 255;
export const TOKEN_DECIMALS = 6;

/** Input bounds enforced by SottoRFQ (encrypted range checks keep the score inside euint64). */
export const MAX_WEIGHT = 10_000n;
export const MAX_PRICE = 1_000_000_000_000_000n; // 1e15 units = 1B tokens at 6 decimals
export const MAX_DAYS = 36_500n;

/** Minimal ERC-20 surface of USDCMock (open test faucet). */
export const ERC20_ABI = [
  {
    type: 'function',
    name: 'mint',
    stateMutability: 'nonpayable',
    inputs: [
      { name: 'to', type: 'address' },
      { name: 'amount', type: 'uint256' },
    ],
    outputs: [],
  },
  {
    type: 'function',
    name: 'balanceOf',
    stateMutability: 'view',
    inputs: [{ name: 'account', type: 'address' }],
    outputs: [{ name: '', type: 'uint256' }],
  },
] as const;

/** Minimal ERC-7984 surface of cUSDCMock that the app calls directly (transfers go through the Zama SDK). */
export const CONF_TOKEN_ABI = [
  {
    type: 'function',
    name: 'setOperator',
    stateMutability: 'nonpayable',
    inputs: [
      { name: 'operator', type: 'address' },
      { name: 'until', type: 'uint48' },
    ],
    outputs: [],
  },
  {
    type: 'function',
    name: 'isOperator',
    stateMutability: 'view',
    inputs: [
      { name: 'holder', type: 'address' },
      { name: 'spender', type: 'address' },
    ],
    outputs: [{ name: '', type: 'bool' }],
  },
  {
    type: 'function',
    name: 'confidentialBalanceOf',
    stateMutability: 'view',
    inputs: [{ name: 'account', type: 'address' }],
    outputs: [{ name: '', type: 'bytes32' }],
  },
] as const;
