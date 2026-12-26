import type { ZamaSDK } from '@zama-fhe/sdk';
import type { Address, Hash, Hex, PublicClient, WalletClient } from 'viem';
import { createPublicClient, decodeErrorResult, http, zeroAddress } from 'viem';
import { bscTestnet } from 'viem/chains';

import { isTransientRelayerError } from './format';

import {
  CUSDCMOCK,
  CONF_TOKEN_ABI,
  ERC20_ABI,
  MAX_BIDS,
  NO_WINNER,
  RPC_URL,
  SOTTO_ESCROW,
  SOTTO_ESCROW_ABI,
  SOTTO_RFQ,
  SOTTO_RFQ_ABI,
  USDCMOCK,
} from './chain';

// ── on-chain enums ─────────────────────────────────────────────────────────

export const FUNDING = { Pending: 0, Funded: 1, Unfunded: 2 } as const;
export const DEPOSIT = { None: 0, Pending: 1, Funded: 2, Unfunded: 3, Settled: 4 } as const;
export { MAX_BIDS, NO_WINNER };

export type RfqView = {
  id: number;
  buyer: Address;
  deadline: bigint;
  bidCount: number;
  closed: boolean;
  revealed: boolean;
  winnerIndex: number;
  winner: Address;
  funding: number;
  budgetHandle: Hash;
  wPriceHandle: Hash;
  wSpeedHandle: Hash;
  winnerIdxHandle: Hash;
  fundingOkHandle: Hash;
};

export type BidView = {
  index: number;
  seller: Address;
  priceHandle: Hash;
  deliveryDaysHandle: Hash;
};

export type DepositView = {
  buyer: Address;
  amountHandle: Hash;
  fundingOkHandle: Hash;
  state: number;
};

type RawRfq = {
  buyer: Address;
  deadline: bigint;
  bidCount: number;
  closed: boolean;
  revealed: boolean;
  winnerIndex: number;
  winner: Address;
  funding: number;
  budgetHandle: Hash;
  wPriceHandle: Hash;
  wSpeedHandle: Hash;
  winnerIdxHandle: Hash;
  fundingOkHandle: Hash;
};

// ── reads ──────────────────────────────────────────────────────────────────

export async function readRfq(publicClient: PublicClient, id: number): Promise<RfqView> {
  const v = (await publicClient.readContract({
    address: SOTTO_RFQ,
    abi: SOTTO_RFQ_ABI,
    functionName: 'getRfq',
    args: [BigInt(id)],
  })) as unknown as RawRfq;
  return {
    id,
    buyer: v.buyer,
    deadline: v.deadline,
    bidCount: Number(v.bidCount),
    closed: v.closed,
    revealed: v.revealed,
    winnerIndex: Number(v.winnerIndex),
    winner: v.winner,
    funding: Number(v.funding),
    budgetHandle: v.budgetHandle,
    wPriceHandle: v.wPriceHandle,
    wSpeedHandle: v.wSpeedHandle,
    winnerIdxHandle: v.winnerIdxHandle,
    fundingOkHandle: v.fundingOkHandle,
  };
}

/** All RFQs, newest first. */
export async function listRfqs(publicClient: PublicClient): Promise<RfqView[]> {
  const count = Number(
    await publicClient.readContract({ address: SOTTO_RFQ, abi: SOTTO_RFQ_ABI, functionName: 'rfqCount' }),
  );
  const views = await Promise.all(
    Array.from({ length: count }, (_, id) => readRfq(publicClient, id).catch(() => undefined)),
  );
  return views.filter((v): v is RfqView => Boolean(v)).reverse();
}

export async function readDeposit(publicClient: PublicClient, id: number): Promise<DepositView> {
  const d = (await publicClient.readContract({
    address: SOTTO_ESCROW,
    abi: SOTTO_ESCROW_ABI,
    functionName: 'getDeposit',
    args: [BigInt(id)],
  })) as unknown as [Address, Hash, Hash, number];
  return { buyer: d[0], amountHandle: d[1], fundingOkHandle: d[2], state: Number(d[3]) };
}

export async function readBids(publicClient: PublicClient, rfq: RfqView): Promise<BidView[]> {
  return Promise.all(
    Array.from({ length: rfq.bidCount }, async (_, index) => {
      const b = (await publicClient.readContract({
        address: SOTTO_RFQ,
        abi: SOTTO_RFQ_ABI,
        functionName: 'getBid',
        args: [BigInt(rfq.id), index],
      })) as unknown as [Address, Hash, Hash];
      return { index, seller: b[0], priceHandle: b[1], deliveryDaysHandle: b[2] };
    }),
  );
}

export async function readWinnerPriceHandle(publicClient: PublicClient, id: number): Promise<Hash> {
  return (await publicClient.readContract({
    address: SOTTO_RFQ,
    abi: SOTTO_RFQ_ABI,
    functionName: 'winnerPriceHandle',
    args: [BigInt(id)],
  })) as Hash;
}

export async function isOperator(publicClient: PublicClient, holder: Address): Promise<boolean> {
  return (await publicClient.readContract({
    address: CUSDCMOCK,
    abi: CONF_TOKEN_ABI,
    functionName: 'isOperator',
    args: [holder, SOTTO_ESCROW],
  })) as boolean;
}

export async function readBudgetReadable(
  publicClient: PublicClient,
  id: number,
  who: Address,
): Promise<boolean> {
  return (await publicClient.readContract({
    address: SOTTO_RFQ,
    abi: SOTTO_RFQ_ABI,
    functionName: 'isBudgetReadable',
    args: [BigInt(id), who],
  })) as boolean;
}

export async function readPriceReadable(
  publicClient: PublicClient,
  id: number,
  bidIdx: number,
  who: Address,
): Promise<boolean> {
  return (await publicClient.readContract({
    address: SOTTO_RFQ,
    abi: SOTTO_RFQ_ABI,
    functionName: 'isPriceReadable',
    args: [BigInt(id), bidIdx, who],
  })) as boolean;
}

export async function readPublicUsdc(publicClient: PublicClient, holder: Address): Promise<bigint> {
  return (await publicClient.readContract({
    address: USDCMOCK,
    abi: ERC20_ABI,
    functionName: 'balanceOf',
    args: [holder],
  })) as bigint;
}

// ── writes (dynamic dispatch over the generated ABI) ───────────────────────

type RfqWrite =
  | 'createRfq'
  | 'attestFunding'
  | 'submitBid'
  | 'close'
  | 'finalizeReveal'
  | 'reclaimEmpty';

// BSC testnet accepts 0.1 gwei, but wallets default to 1 gwei (10x the real cost). Propose the
// node's gas price so a full 3-bid RFQ costs ~0.0004 tBNB instead of ~0.004 tBNB. If the read
// fails, omit the field and let the wallet estimate as before.
const gasClient = createPublicClient({
  chain: bscTestnet,
  transport: http(typeof window === 'undefined' ? RPC_URL : '/api/rpc', { timeout: 15_000, retryCount: 2 }),
});

async function suggestedGasPrice(): Promise<bigint | undefined> {
  try {
    const gp = await gasClient.getGasPrice();
    return gp > 0n ? gp : undefined;
  } catch {
    return undefined;
  }
}

export async function writeRfq(
  walletClient: WalletClient,
  account: Address,
  functionName: RfqWrite,
  args: readonly unknown[],
): Promise<Hash> {
  const gasPrice = await suggestedGasPrice();
  return (walletClient.writeContract as unknown as (p: unknown) => Promise<Hash>)({
    address: SOTTO_RFQ,
    abi: SOTTO_RFQ_ABI,
    functionName,
    args,
    account,
    chain: bscTestnet,
    ...(gasPrice ? { gasPrice } : {}),
  });
}

export async function mintUsdc(walletClient: WalletClient, account: Address, amount: bigint): Promise<Hash> {
  const gasPrice = await suggestedGasPrice();
  return (walletClient.writeContract as unknown as (p: unknown) => Promise<Hash>)({
    address: USDCMOCK,
    abi: ERC20_ABI,
    functionName: 'mint',
    args: [account, amount],
    account,
    chain: bscTestnet,
    ...(gasPrice ? { gasPrice } : {}),
  });
}

export async function setEscrowOperator(walletClient: WalletClient, account: Address): Promise<Hash> {
  const gasPrice = await suggestedGasPrice();
  return (walletClient.writeContract as unknown as (p: unknown) => Promise<Hash>)({
    address: CUSDCMOCK,
    abi: CONF_TOKEN_ABI,
    functionName: 'setOperator',
    args: [SOTTO_ESCROW, (1n << 48n) - 1n],
    account,
    chain: bscTestnet,
    ...(gasPrice ? { gasPrice } : {}),
  });
}

const REVERT_TEXT: Record<string, string> = {
  DeadlinePassed: 'the bidding deadline has passed',
  DeadlineNotReached: 'the bidding deadline has not been reached yet',
  RfqNotFunded: 'the RFQ is not funded yet',
  FundingAlreadyResolved: 'the funding bit is already resolved',
  RfqAlreadyClosed: 'the RFQ is already closed',
  RfqNotClosed: 'the RFQ is not closed yet',
  AlreadyRevealed: 'the winner is already revealed',
  AuctionFull: 'this RFQ already has six bids',
  AlreadyBid: 'this wallet already has a bid on this RFQ',
  BuyerCannotBid: 'the buyer cannot bid on their own RFQ',
  NoBids: 'the RFQ has no bids',
  HasBids: 'the RFQ has bids and cannot be reclaimed',
  BadHandles: 'one of the encrypted inputs was empty',
  UnknownWinnerIndex: 'the revealed winner index is out of range',
  NotBuyer: 'only the buyer can do that',
  RfqNotFound: 'the RFQ does not exist',
};

function findRevertData(error: unknown): Hex | undefined {
  const seen = new Set<unknown>();
  let cur: unknown = error;
  while (cur && typeof cur === 'object' && !seen.has(cur)) {
    seen.add(cur);
    const obj = cur as Record<string, unknown>;
    for (const key of ['data', 'raw', 'revertData']) {
      const v = obj[key];
      if (typeof v === 'string' && /^0x[0-9a-fA-F]{8,}$/.test(v)) return v as Hex;
      if (v && typeof v === 'object') {
        const inner = (v as { data?: unknown }).data;
        if (typeof inner === 'string' && /^0x[0-9a-fA-F]{8,}$/.test(inner)) return inner as Hex;
      }
    }
    cur = obj.cause;
  }
  return undefined;
}

/** Turn a mined-but-reverted transaction into a readable reason where possible. */
export async function explainRevert(publicClient: PublicClient, hash: Hash): Promise<string> {
  try {
    const [tx, receipt] = await Promise.all([
      publicClient.getTransaction({ hash }),
      publicClient.getTransactionReceipt({ hash }),
    ]);
    if (tx.to) {
      const blockNumber = receipt.blockNumber > 0n ? receipt.blockNumber - 1n : undefined;
      await publicClient.call({
        account: tx.from,
        to: tx.to,
        data: tx.input,
        value: tx.value,
        ...(blockNumber !== undefined ? { blockNumber } : {}),
      });
    }
  } catch (e) {
    const data = findRevertData(e);
    if (data) {
      try {
        const decoded = decodeErrorResult({ abi: SOTTO_RFQ_ABI, data });
        const reason = REVERT_TEXT[decoded.errorName];
        if (reason) return `Transaction reverted on-chain: ${reason} (${decoded.errorName}).`;
        return `Transaction reverted on-chain: ${decoded.errorName}.`;
      } catch {
        // not a Sotto custom error; fall through to the generic message
      }
    }
  }
  return `Transaction reverted on-chain: ${hash}. Check the explorer for the revert reason.`;
}

// ── encryption / decryption via the Zama SDK ───────────────────────────────

export type EncryptedInputs = { encryptedValues: Hash[]; inputProof: Hash };

// The SDK retries a failed relayer fetch 3 times, 1 s apart. A relay blip can outlast that, so
// retry the whole call twice more before reporting failure. Encryption, user decryption and
// public decryption are side-effect free until a transaction is sent separately.
const RELAYER_RETRY_DELAYS_MS = [1500, 4000];

async function withRelayerRetry<T>(fn: () => Promise<T>): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= RELAYER_RETRY_DELAYS_MS.length; attempt++) {
    try {
      return await fn();
    } catch (e) {
      lastError = e;
      if (attempt >= RELAYER_RETRY_DELAYS_MS.length || !isTransientRelayerError(e)) throw e;
      await new Promise((resolve) => setTimeout(resolve, RELAYER_RETRY_DELAYS_MS[attempt]));
    }
  }
  throw lastError;
}

export async function encryptUint64(
  sdk: ZamaSDK,
  contractAddress: Address,
  userAddress: Address,
  values: bigint[],
): Promise<EncryptedInputs> {
  const res = await withRelayerRetry(() =>
    sdk.encrypt({
      values: values.map((value) => ({ type: 'euint64' as const, value })),
      contractAddress,
      userAddress,
    }),
  );
  return { encryptedValues: [...res.encryptedValues] as Hash[], inputProof: res.inputProof as Hash };
}

/** Decrypt a value the connected wallet is ACL-allowed to read (own bid, own balance, budget, winning amount). */
export async function decryptOwn(sdk: ZamaSDK, handle: Hash, contractAddress: Address): Promise<bigint> {
  const clear = (await withRelayerRetry(
    () =>
      sdk.decryption.decryptValues([{ encryptedValue: handle, contractAddress }]) as Promise<
        Record<string, string | number | bigint>
      >,
  )) as Record<string, string | number | bigint>;
  return BigInt(clear[handle]);
}

export type PublicDecryption = {
  value: unknown;
  raw: string;
  handles: Hash[];
  abiEncodedClearValues: Hash;
  decryptionProof: Hash;
};

/** Public decryption used for the two public bits: fundingOk and the winner index. */
export async function decryptPublic(sdk: ZamaSDK, handle: Hash): Promise<PublicDecryption> {
  const res = await withRelayerRetry(() => sdk.decryption.decryptPublicValues([handle]));
  const clearValues = res.clearValues as Record<string, unknown>;
  const raw = Object.values(clearValues)[0];
  return {
    value: raw,
    raw: String(raw),
    handles: [handle],
    abiEncodedClearValues: res.abiEncodedClearValues as Hash,
    decryptionProof: res.decryptionProof as Hash,
  };
}

export function asBool(value: unknown): boolean {
  return value === true || value === 1n || value === 1 || value === '1' || value === 'true';
}

// ── derived state ──────────────────────────────────────────────────────────

export type Tone = 'muted' | 'amber' | 'green' | 'red' | 'blue';

export type Phase = {
  key:
    | 'awaiting-funding'
    | 'unfunded'
    | 'open'
    | 'ready-close'
    | 'empty'
    | 'ready-reveal'
    | 'settled'
    | 'no-winner';
  label: string;
  tone: Tone;
};

export function rfqPhase(rfq: RfqView, nowSec: number): Phase {
  if (rfq.funding === FUNDING.Pending) return { key: 'awaiting-funding', label: 'Proving funds', tone: 'amber' };
  if (rfq.funding === FUNDING.Unfunded) return { key: 'unfunded', label: 'Unfunded, never opened', tone: 'red' };
  if (rfq.revealed) {
    if (!rfq.winner || rfq.winner === zeroAddress) {
      return { key: 'no-winner', label: 'No winner, refunded', tone: 'muted' };
    }
    return { key: 'settled', label: 'Settled, winner paid', tone: 'green' };
  }
  if (rfq.closed) return { key: 'ready-reveal', label: 'Scored, reveal open', tone: 'blue' };
  if (nowSec < Number(rfq.deadline)) return { key: 'open', label: 'Open for sealed bids', tone: 'green' };
  if (rfq.bidCount === 0) return { key: 'empty', label: 'Empty, reclaimable', tone: 'amber' };
  return { key: 'ready-close', label: 'Deadline reached', tone: 'blue' };
}

export function depositStateLabel(state: number): string {
  switch (state) {
    case DEPOSIT.Pending:
      return 'Pending';
    case DEPOSIT.Funded:
      return 'Funded';
    case DEPOSIT.Unfunded:
      return 'Unfunded';
    case DEPOSIT.Settled:
      return 'Settled';
    default:
      return 'None';
  }
}

export function hasBidFrom(bids: BidView[], who?: Address): BidView | undefined {
  if (!who) return undefined;
  return bids.find((b) => b.seller.toLowerCase() === who.toLowerCase());
}
