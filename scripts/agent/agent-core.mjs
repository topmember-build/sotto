// Sotto seller agent core: watch RFQs, price from a private cost model, seal a bid, check
// settlement, withdraw proceeds, and keep an ERC-8004 identity + deal record.
//
// Shared by the standalone CLI (sotto-agent.mjs) and the mixnet demo run
// (agent-rfq-mixnet.mjs). Everything here takes a `read` and a `send` function so the same
// logic runs on a direct RPC transport or on the fail-closed Nym mixnet transport.

import { existsSync, readFileSync, writeFileSync } from 'node:fs';

import { formatUnits, parseUnits } from 'viem';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';

import { planBid } from './cost-model.mjs';
import { ERC8004, IDENTITY_ABI, readIdentity, registerAgent } from './erc8004.mjs';

export const SOTTO = {
  rfq: '0x088a1c5d93a06fe43a28dfbf3b845d34e4a842d3',
  escrow: '0x6cE3f44522c5d0800ce3F209615ffb6Dab9c3dBE',
  cusdc: '0xbD875FBC6048461f703691793049Da082CeF9e78',
  usdc: '0xF468c93b4F9c5Fc72698d0674B7C5c61ceD124DC',
};

export const WALLETS_FILE = '.sotto-wallets.json';
export const AGENT_STATE_FILE = '.sotto-agent.json';
export const DEFAULT_MODEL_FILE = 'scripts/agent/cost-model.example.json';

export const ERC20_ABI = [
  {
    type: 'function',
    name: 'balanceOf',
    stateMutability: 'view',
    inputs: [{ name: 'account', type: 'address' }],
    outputs: [{ name: '', type: 'uint256' }],
  },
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
];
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
];

export const usd = (n) => parseUnits(String(n), 6);
export const fmt = (units) => formatUnits(units, 6);
export const fmtUsdc = (units) => `${fmt(units)} cUSDC`;

export function loadRfqAbi() {
  return JSON.parse(readFileSync('artifacts/contracts/SottoRFQ.sol/SottoRFQ.json', 'utf8')).abi;
}

/** Return the agent's private key from .sotto-wallets.json, creating a fresh wallet on first use. */
export function loadOrCreateAgentKey(file = WALLETS_FILE) {
  const wallets = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
  if (typeof wallets.agent !== 'string' || !/^0x[0-9a-fA-F]{64}$/.test(wallets.agent)) {
    wallets.agent = generatePrivateKey();
    writeFileSync(file, JSON.stringify(wallets, null, 2) + '\n');
  }
  return wallets.agent;
}

/** Read another wallet (buyer, or a scripted seller) from .sotto-wallets.json. Never log the key. */
export function loadWalletKey(name, index, file = WALLETS_FILE) {
  const wallets = JSON.parse(readFileSync(file, 'utf8'));
  const key = index === undefined ? wallets[name] : wallets[name]?.[index];
  if (typeof key !== 'string' || !/^0x[0-9a-fA-F]{64}$/.test(key))
    throw new Error(`wallet ${name}${index === undefined ? '' : `[${index}]`} missing from ${file}`);
  return key;
}

export function loadAgentState(file = AGENT_STATE_FILE) {
  return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
}

export function saveAgentState(state, file = AGENT_STATE_FILE) {
  writeFileSync(file, JSON.stringify(state, null, 2) + '\n');
}

export function loadModel(file = DEFAULT_MODEL_FILE) {
  return JSON.parse(readFileSync(file, 'utf8'));
}

/**
 * Find funded RFQs that are still open for sealed bids and that the agent has not bid on.
 * Only the most recent `lookback` RFQs are read. Never reads the budget or weights (encrypted).
 */
export async function findOpenRfqs({ read, abi, rfq = SOTTO.rfq, agent, lookback = 8, now, maxBids = 6 }) {
  const count = await read(rfq, abi, 'rfqCount');
  const from = count > BigInt(lookback) ? count - BigInt(lookback) : 0n;
  const open = [];
  for (let id = from; id < count; id++) {
    const v = await read(rfq, abi, 'getRfq', [id]);
    const bidCount = Number(v.bidCount);
    if (Number(v.funding) !== 1 || v.closed || v.revealed) continue;
    if (BigInt(v.deadline) <= BigInt(now)) continue;
    if (bidCount >= maxBids) continue;
    if (agent) {
      let mine = false;
      for (let i = 0; i < bidCount; i++) {
        const [seller] = await read(rfq, abi, 'getBid', [id, i]);
        if (seller.toLowerCase() === agent.toLowerCase()) mine = true;
      }
      if (mine) continue;
    }
    open.push({ id: Number(id), buyer: v.buyer, deadline: v.deadline, bidCount, funding: Number(v.funding) });
  }
  return open;
}

/**
 * Decrypt the agent's own cUSDCMock balance. Returns 0n when the handle is zero/unreadable.
 * A dropped network response is retried (the SDK decrypt call is read-only); a missing handle is
 * not retried and still returns 0n.
 */
export async function confidentialBalance(
  sdk,
  address,
  token = SOTTO.cusdc,
  { attempts = 5, retryDelayMs = 6000, log } = {},
) {
  const networkError =
    /failed after|no reply|timeout|timed out|took too long|HTTP request failed|fetch failed|operation timed out|ECONN|socket|TLS handshake/i;
  const parts = (e) => {
    const out = [];
    for (let c = e, d = 0; c && d < 5; d++, c = c.cause) out.push(c.shortMessage ?? c.message ?? String(c));
    return out.join(' <- ');
  };
  for (let attempt = 1; ; attempt++) {
    try {
      return await sdk.createToken(token).balanceOf(address);
    } catch (e) {
      const text = parts(e);
      if (attempt >= attempts || !networkError.test(text)) return 0n;
      log?.(`confidential balance read failed (${text.slice(0, 90)}); retry ${attempt}/${attempts - 1}`);
      await new Promise((r) => setTimeout(r, Math.min(retryDelayMs * attempt, 20_000)));
    }
  }
}

/**
 * Price with the private model, encrypt (price, deliveryDays) and submit one sealed bid.
 * Refuses unless the RFQ is funded, open, before its deadline, not full, and not already bid.
 */
export async function placeBid({
  read,
  send,
  blockTimestamp,
  sdk,
  account,
  abi,
  rfq = SOTTO.rfq,
  rfqId,
  model,
  log = () => {},
}) {
  const id = BigInt(rfqId);
  const view = await read(rfq, abi, 'getRfq', [id]);
  const bidCount = Number(view.bidCount);
  if (Number(view.funding) !== 1) throw new Error(`RFQ #${rfqId} is not funded (funding=${view.funding})`);
  if (view.closed || view.revealed) throw new Error(`RFQ #${rfqId} is already closed`);
  if (BigInt(view.deadline) <= BigInt(blockTimestamp)) throw new Error(`RFQ #${rfqId} deadline has passed`);
  if (bidCount >= 6) throw new Error(`RFQ #${rfqId} is full (6 bids)`);
  for (let i = 0; i < bidCount; i++) {
    const [seller] = await read(rfq, abi, 'getBid', [id, i]);
    if (seller.toLowerCase() === account.address.toLowerCase()) throw new Error(`agent already bid on RFQ #${rfqId}`);
  }
  const plan = planBid(model); // throws CostModelError (no bid) on walk-away / bounds
  log(
    `[agent] RFQ #${rfqId} is funded, ${bidCount}/6 bids, ${Number(view.deadline) - Number(blockTimestamp)}s to deadline`,
  );
  log(`[agent] private cost model priced the bid at ${fmtUsdc(plan.price)}, delivery ${plan.days} days`);
  // Encryption is read-only client work, so a failed relayer round trip is safe to retry.
  let enc;
  for (let attempt = 1; ; attempt++) {
    try {
      enc = await sdk.encrypt({
        values: [
          { type: 'euint64', value: plan.price },
          { type: 'euint64', value: plan.days },
        ],
        contractAddress: rfq,
        userAddress: account.address,
      });
      break;
    } catch (e) {
      if (attempt >= 5) throw e;
      log(`[agent] encrypt failed (${e?.shortMessage ?? e?.message ?? e}); retry ${attempt}/4`);
      await new Promise((r) => setTimeout(r, 4000 * attempt));
    }
  }
  log('[agent] encrypted (price, deliveryDays) with the Zama relayer');
  const receipt = await send({
    address: rfq,
    abi,
    functionName: 'submitBid',
    args: [id, ...enc.encryptedValues, enc.inputProof],
  });
  log(`[agent] sealed bid stored at index ${bidCount}: tx ${receipt.transactionHash} (gas ${receipt.gasUsed})`);
  return {
    rfqId: Number(id),
    index: bidCount,
    price: plan.price,
    days: plan.days,
    txHash: receipt.transactionHash,
    gasUsed: receipt.gasUsed.toString(),
  };
}

/** Register the agent on ERC-8004 once; reuse the saved agentId when the agent wallet still owns it. */
export async function ensureAgentIdentity({ read, send, owner, state, saveState, image, log = () => {} }) {
  if (state.agentId !== undefined) {
    const chainOwner = await read(ERC8004.identityRegistry, IDENTITY_ABI, 'ownerOf', [BigInt(state.agentId)]);
    if (chainOwner.toLowerCase() === owner.toLowerCase()) {
      log(`[erc8004] reusing registered identity agentId ${state.agentId}`);
      return { agentId: Number(state.agentId), reused: true, owner: chainOwner };
    }
  }
  const reg = await registerAgent({ send, image, log });
  saveState({
    ...state,
    agentId: Number(reg.agentId),
    owner,
    agentURI: reg.agentURI,
    registeredAt: new Date().toISOString(),
    txs: reg.txs,
  });
  return { agentId: Number(reg.agentId), reused: false, owner, ...reg };
}

/** Confirm the agent's own winning bid and identity record on chain (read-only). */
export async function readAgentIdentity({ read, agentId }) {
  return readIdentity({ read, agentId });
}

/**
 * Withdraw cUSDCMock to public USDCMock through the ERC-7984 wrapper (unshield -> finalize).
 * Note: USDCMock is a public ERC-20, so the withdrawn amount is public after this step.
 */
export async function withdrawProceeds({
  sdk,
  read,
  account,
  amount,
  token = SOTTO.cusdc,
  underlying = SOTTO.usdc,
  log = () => {},
}) {
  const wrapped = sdk.createWrappedToken(token);
  const before = await wrapped.balanceOf(account.address);
  const want = amount === undefined ? before : amount;
  if (want <= 0n) throw new Error('nothing to withdraw: cUSDCMock balance is zero');
  if (want > before) throw new Error(`withdraw ${fmt(want)} exceeds cUSDCMock balance ${fmt(before)}`);
  const usdcBefore = await read(underlying, ERC20_ABI, 'balanceOf', [account.address]);
  // The wrapper burns the caller's cUSDCMock on unwrap, so it must be an operator for the holder.
  const maxUntil = (1n << 48n) - 1n;
  const isOp = await read(token, CONF_TOKEN_ABI, 'isOperator', [account.address, token]);
  let operatorTxHash = null;
  if (!isOp) {
    const op = await sdk.createToken(token).setOperator(token, maxUntil);
    operatorTxHash = op.txHash;
    log(`[agent] wrapper set as cUSDCMock operator until 2^48-1: ${op.txHash}`);
  }
  let unwrapTxHash = null;
  let finalizeTxHash = null;
  let result = null;
  let recoveredFrom = null;
  for (let attempt = 1; ; attempt++) {
    unwrapTxHash = null;
    finalizeTxHash = null;
    try {
      result = await wrapped.unshield(want, {
        onUnwrapSubmitted: (hash) => {
          unwrapTxHash = hash;
          log(`[agent] unwrap requested: ${hash} (${fmt(want)} cUSDCMock -> USDCMock)`);
        },
        onFinalizeSubmitted: (hash) => {
          finalizeTxHash = hash;
        },
      });
      break;
    } catch (e) {
      const msg = (x) => x?.shortMessage ?? x?.message ?? String(x);
      const errText = [e?.name, msg(e), msg(e?.cause), msg(e?.cause?.cause)].filter(Boolean).join(' ');
      const alreadyFinalized = /already finalized|funds were delivered/i.test(errText);
      // SDK docs: an "unwrap request is already finalized" error means the funds were delivered
      // (the wrapper on BSC testnet settles unwrap in one transaction, so the follow-up finalize
      // reverts as already finalized). Trust it only once the public USDCMock balance proves it.
      const usdcNow = await read(underlying, ERC20_ABI, 'balanceOf', [account.address]).catch(() => null);
      const delivered = usdcNow !== null && usdcNow - usdcBefore >= want;
      if (delivered) {
        recoveredFrom = alreadyFinalized ? msg(e) : `funds delivered on chain despite SDK error: ${msg(e)}`;
        log(
          `[agent] unwrap request is already finalized (${recoveredFrom.slice(0, 120)}); USDCMock balance confirms delivery`,
        );
        break;
      }
      if (!delivered && unwrapTxHash === null && attempt < 3) {
        // Nothing was delivered and no unwrap transaction was reported: an RPC stall hit before
        // submission. Only retry if the confidential balance is still intact (nothing was burned).
        const cusdcNow = await wrapped.balanceOf(account.address).catch(() => null);
        if (cusdcNow !== null && cusdcNow >= before) {
          log(
            `[agent] withdraw attempt ${attempt} failed before submitting the unwrap (${msg(e).slice(0, 100)}); retry ${attempt}/2`,
          );
          await new Promise((r) => setTimeout(r, 4000 * attempt));
          continue;
        }
      }
      throw e;
    }
  }
  const usdcAfter = await read(underlying, ERC20_ABI, 'balanceOf', [account.address]);
  const after = await wrapped.balanceOf(account.address).catch(() => 0n);
  if (result) {
    log(
      `[agent] unwrap finalized: ${result.txHash} (gas ${result.receipt?.gasUsed}); withdrawn ${fmt(usdcAfter - usdcBefore)} USDCMock`,
    );
  } else {
    log(`[agent] unwrap confirmed on chain by balances; withdrawn ${fmt(usdcAfter - usdcBefore)} USDCMock`);
  }
  return {
    amount: want,
    balanceBefore: before,
    balanceAfter: after,
    usdcBefore,
    usdcAfter,
    operatorTxHash,
    unwrapTxHash,
    finalizeTxHash: finalizeTxHash ?? result?.txHash ?? null,
    finalizeGasUsed: result?.receipt?.gasUsed?.toString() ?? null,
    recoveredFrom,
  };
}

export { ERC8004 };
