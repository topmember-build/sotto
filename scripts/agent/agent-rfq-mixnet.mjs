#!/usr/bin/env node
// Live demo: the Sotto seller agent wins a sealed-bid RFQ over the Nym mixnet.
//   node scripts/agent/agent-rfq-mixnet.mjs [--deadline 600] [--model scripts/agent/cost-model.example.json] [--no-withdraw] [--save]
//
// One funded RFQ on BSC testnet, every request through the fail-closed Nym transport:
//   buyer encrypts budget + weights, posts the RFQ (escrow pulls the budget ciphertext)
//   KMS public-decrypts the funding bit, owner relays attestFunding
//   scripted sellers A and B submit sealed bids
//   the agent registers its ERC-8004 identity (once), prices from its PRIVATE cost model,
//     encrypts (price, deliveryDays) and submits one sealed bid through agent-core
//   deadline passes, close() scores in FHE, finalizeReveal() pays the winner
//   buyer records the completed deal on the ERC-8004 Reputation Registry (public count, no amount)
//   agent verifies its encrypted cUSDCMock payment, decrypts its balance, and unshields to USDCMock
// The diagnostics-channel bypass detector runs from before tunnel setup to the end and must be clean.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';

import { ZamaSDK } from '@zama-fhe/sdk';
import { bscTestnet as bscFhe } from '@zama-fhe/sdk/chains';
import { node } from '@zama-fhe/sdk/node';
import { createConfig } from '@zama-fhe/sdk/viem';
import {
  createPublicClient,
  createWalletClient,
  formatEther,
  parseEther,
  parseEventLogs,
  parseUnits,
  zeroHash,
} from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { bscTestnet, sepolia } from 'viem/chains';

import { asSdkKey, DEFAULT_KEY_CACHE, getFheKeyOverMixnet } from '../nym/fhe-key.mjs';
import { ALLOWED_HOSTS, SEPOLIA_RPC, enterMixnetApp, withMixnetChain } from '../nym/transport.mjs';
import {
  AGENT_STATE_FILE,
  CONF_TOKEN_ABI,
  DEFAULT_MODEL_FILE,
  ERC20_ABI,
  ERC8004,
  SOTTO,
  WALLETS_FILE,
  confidentialBalance,
  ensureAgentIdentity,
  fmt,
  fmtUsdc,
  loadAgentState,
  loadModel,
  loadOrCreateAgentKey,
  loadWalletKey,
  placeBid,
  saveAgentState,
  withdrawProceeds,
} from './agent-core.mjs';
import { planBid } from './cost-model.mjs';
import { IDENTITY_ABI, REPUTATION_ABI, encodeDataUri, readIdentity, readReputation, recordDeal } from './erc8004.mjs';

if (existsSync('.env')) {
  for (const line of readFileSync('.env', 'utf8').split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2];
  }
}
const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : fallback;
};
const has = (name) => process.argv.includes(`--${name}`);
const SAVE = has('save');
const WITHDRAW = !has('no-withdraw');
const DEADLINE_SECONDS = BigInt(arg('deadline', '600'));
const KEY_CACHE = arg('key-cache', DEFAULT_KEY_CACHE);
const MODEL_FILE = arg('model', DEFAULT_MODEL_FILE);

const RPC = process.env.BSC_TESTNET_RPC_URL ?? 'https://bsc-testnet-rpc.publicnode.com';
const PK = process.env.BSC_TESTNET_PRIVATE_KEY;
if (!PK) throw new Error('BSC_TESTNET_PRIVATE_KEY missing');

const ABI = JSON.parse(readFileSync('artifacts/contracts/SottoRFQ.sol/SottoRFQ.json', 'utf8')).abi;
const ESCROW_ABI = JSON.parse(readFileSync('artifacts/contracts/SottoEscrow.sol/SottoEscrow.json', 'utf8')).abi;

const usd = (n) => parseUnits(String(n), 6);
const BUDGET = usd(1000);
const W_PRICE = 60n;
const W_SPEED = 40n;
const MAX_UINT48 = (1n << 48n) - 1n;
const EXPECTED_AGENT_INDEX = 2; // bids: seller A idx 0, seller B idx 1, agent idx 2
// Scripted competitors (their prices are the demo driver's inputs, like the buyers in rfq-e2e).
const SELLERS = [
  { name: 'A', price: usd(950), days: 20n }, // 60*950 + 40*20 = 57,800
  { name: 'B', price: usd(980), days: 5n }, //  60*980 + 40*5  = 59,000
];
const GAS_FLOOR = parseEther('0.0003');
const GAS_TOPUP = parseEther('0.0004');

const scoreOf = (price, days) => W_PRICE * price + W_SPEED * days;

const lines = [];
const t0 = Date.now();
const log = (s = '') => {
  const line = `[+${((Date.now() - t0) / 1000).toFixed(1)}s] ${s}`;
  console.log(line);
  lines.push(line);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const timings = {};
const txList = [];
const txs = {};
const evidence = {
  kind: 'sotto-agent-rfq-over-mixnet',
  at: new Date().toISOString(),
  network: 'bsc-testnet',
  rpcHost: new URL(RPC).hostname,
  contracts: {
    rfq: SOTTO.rfq,
    escrow: SOTTO.escrow,
    cusdc: SOTTO.cusdc,
    usdc: SOTTO.usdc,
    identityRegistry: ERC8004.identityRegistry,
    reputationRegistry: ERC8004.reputationRegistry,
  },
};

async function main() {
  // The agent prices from its own private cost model before touching the network. The model's
  // inputs stay in the agent's config: they are never printed and never written to evidence.
  const model = loadModel(MODEL_FILE);
  const plan = planBid(model);
  const agentScore = scoreOf(plan.price, plan.days);
  const rivalScores = SELLERS.map((s) => ({ name: s.name, score: scoreOf(s.price, s.days) }));
  if (plan.price > BUDGET) throw new Error(`model bid ${fmt(plan.price)} exceeds the demo budget ${fmt(BUDGET)}`);
  if (!rivalScores.every((r) => agentScore < r.score)) {
    throw new Error(
      `model bid (${fmt(plan.price)}, ${plan.days}d) does not beat the scripted rivals; pick a model that wins`,
    );
  }
  log(
    `[agent] private cost model (${MODEL_FILE}) priced the sealed bid at ${fmtUsdc(plan.price)}, delivery ${plan.days} days`,
  );
  log(
    `        score ${agentScore} vs scripted rivals ${rivalScores.map((r) => `${r.name}=${r.score}`).join(', ')} (lower wins)`,
  );

  // 1. Tunnel up + FHE key.
  const app = await enterMixnetApp({
    allowHosts: [...new Set([...ALLOWED_HOSTS, new URL(RPC).hostname])],
    quiet: true,
  });
  log(`[0] Nym tunnel ready in ${app.setupSeconds.toFixed(1)}s; key cache ${KEY_CACHE}`);

  // Key fetches go through the same fail-closed guard as every other app-phase request.
  const mixKey = await getFheKeyOverMixnet({ mixFetch: app.fetch, cachePrefix: KEY_CACHE, log: (s) => log(s.trim()) });
  log(
    `    FHE key: ${mixKey.fromCache ? 'disk cache (originally fetched over the mixnet)' : 'fetched cold over the mixnet'}${
      mixKey.meta?.fetchSeconds ? `, cold fetch ${mixKey.meta.fetchSeconds}s` : ''
    }`,
  );
  evidence.fheKey = { fromCache: Boolean(mixKey.fromCache), fetchSeconds: mixKey.meta?.fetchSeconds ?? null };

  // 2. Clients: every transport is the mixnet transport.
  const transport = app.transport(RPC);
  const publicClient = createPublicClient({ chain: bscTestnet, transport });
  // Pass mixnet clients, not URL strings: the SDK's internal relayer/key-check clients then use
  // the mixnet transport's 150 s timeout instead of viem's 10 s default (4 tries, about 40 s).
  const sepoliaClient = createPublicClient({ chain: sepolia, transport: app.transport(SEPOLIA_RPC) });
  const chain = withMixnetChain(bscFhe, publicClient, sepoliaClient);

  const makeWallet = (pk) => {
    const account = privateKeyToAccount(pk);
    const walletClient = createWalletClient({ account, chain: bscTestnet, transport });
    const sdk = new ZamaSDK(
      createConfig({
        chains: [chain],
        publicClient,
        walletClient,
        relayers: { [chain.id]: node({ fheEncryptionKey: asSdkKey(mixKey), timeout: 180_000 }) },
      }),
    );
    return { account, walletClient, sdk };
  };

  const owner = makeWallet(PK);
  const buyer = makeWallet(loadWalletKey('buyer'));
  const sellers = SELLERS.map((s, i) => ({ ...s, ...makeWallet(loadWalletKey('sellers', i)) }));
  // First run creates the agent's own wallet in .sotto-wallets.json (gitignored); later runs reuse it.
  const agent = makeWallet(loadOrCreateAgentKey());
  log(`        agent wallet ${agent.account.address}`);

  const errorText = (e) => {
    const parts = [];
    for (let c = e, d = 0; c && d < 5; d++, c = c.cause)
      parts.push(c.shortMessage ?? c.details ?? c.message ?? String(c));
    return parts.join(' <- ');
  };
  // The public mixnet drops or stalls individual requests; a read-only RPC call is always safe to
  // repeat. A real revert is not retried.
  const rpcRetry = async (label, fn, { maxAttempts = 8, retryIf } = {}) => {
    for (let attempt = 1; ; attempt++) {
      try {
        return await fn();
      } catch (e) {
        const text = errorText(e);
        const retry =
          e?.name !== 'ClearnetBlockedError' &&
          attempt < maxAttempts &&
          (retryIf ? retryIf(e, text) : !/execution reverted|reverted/i.test(text));
        if (!retry) throw e;
        const waitMs = Math.min(5000 * attempt, 15000);
        log(`    ${label}: ${text.slice(0, 90)}; retry ${attempt}/${maxAttempts - 1} in ${waitMs / 1000}s`);
        await sleep(waitMs);
      }
    }
  };
  const read = (address, abi, functionName, args = []) =>
    rpcRetry(`read ${functionName}`, () => publicClient.readContract({ address, abi, functionName, args }));
  const getBlock = () => rpcRetry('getBlock', () => publicClient.getBlock());
  const waitOk = async (hash, label) => {
    // Receipt polls share the mixnet with everything else, and one slow poll can take minutes on
    // the public network. Wait long enough that a mined transaction is not reported as failed.
    let receipt = null;
    try {
      receipt = await publicClient.waitForTransactionReceipt({ hash, timeout: 600_000 });
    } catch (e) {
      // A timed-out or failed poll does not mean the transaction failed: check the receipt directly.
      for (let attempt = 1; attempt <= 3 && !receipt; attempt++) {
        try {
          receipt = await publicClient.getTransactionReceipt({ hash });
        } catch {
          if (attempt === 3) throw e;
        }
        if (!receipt && attempt < 3) await sleep(3000 * attempt);
      }
      if (!receipt) throw e;
    }
    if (receipt.status !== 'success') throw new Error(`${label} reverted: ${hash}`);
    return receipt;
  };
  // Nonces are tracked per wallet and every fee field is pinned, so a load-balanced RPC backend
  // cannot serve a stale nonce. A full public txpool rejects before broadcast, so retrying that
  // error is safe; anything after a broadcast is never retried.
  const nonces = new Map();
  let gasPrice = null;
  const nextNonce = async (address) => {
    const key = address.toLowerCase();
    if (!nonces.has(key)) {
      nonces.set(
        key,
        await rpcRetry('getTransactionCount', () => publicClient.getTransactionCount({ address, blockTag: 'latest' })),
      );
    }
    return nonces.get(key);
  };
  const bumpNonce = (address) => nonces.set(address.toLowerCase(), nonces.get(address.toLowerCase()) + 1);
  const forgetNonce = (address) => nonces.delete(address.toLowerCase());
  const fee = async () => (gasPrice ??= await rpcRetry('getGasPrice', () => publicClient.getGasPrice()));
  const retryable = /txpool is full|rate limit|too many requests|429 too many/i;
  // These RPC reads happen inside viem before a signed transaction is broadcast, so repeating them
  // cannot double-send. An ambiguous eth_sendRawTransaction failure is never retried here.
  const preBroadcastRpc =
    /eth_estimateGas|eth_chainId|eth_getTransactionCount|eth_gasPrice|eth_getBlockByNumber|eth_call|eth_maxPriorityFeePerGas|eth_getCode|eth_getBalance/i;
  const withTxRetry = async (label, fn) => {
    for (let attempt = 1; ; attempt++) {
      const tx = { broadcast: false };
      try {
        return await fn(tx);
      } catch (e) {
        const text = errorText(e);
        const safe = retryable.test(text) || preBroadcastRpc.test(text);
        if (!tx.broadcast && attempt < 8 && safe) {
          log(`    ${label}: ${text.slice(0, 90)}; retry ${attempt}/7 in ${3 * attempt}s`);
          await sleep(3000 * attempt);
          continue;
        }
        throw e;
      }
    }
  };
  const send = async (w, address, functionName, args, abi = ABI) =>
    withTxRetry(functionName, async (tx) => {
      const nonce = await nextNonce(w.account.address);
      const hash = await w.walletClient.writeContract({
        address,
        abi,
        functionName,
        args,
        account: w.account,
        chain: bscTestnet,
        nonce,
        gasPrice: await fee(),
      });
      tx.broadcast = true;
      bumpNonce(w.account.address);
      const receipt = await waitOk(hash, functionName);
      txList.push({
        fn: functionName,
        from: w.account.address,
        hash,
        gas: receipt.gasUsed.toString(),
        block: Number(receipt.blockNumber),
        nonce: Number(nonce),
      });
      log(`    tx ${functionName}: ${hash} (gas ${receipt.gasUsed}, block ${receipt.blockNumber}, nonce ${nonce})`);
      return receipt;
    });
  // Adapter for agent-core and erc8004 helpers: send({ address, abi, functionName, args }) -> receipt.
  const ercSend = (w) => (tx) => send(w, tx.address, tx.functionName, tx.args, tx.abi);
  const transfer = async (w, to, value) =>
    withTxRetry('dust', async (tx) => {
      const nonce = await nextNonce(w.account.address);
      const hash = await w.walletClient.sendTransaction({
        to,
        value,
        account: w.account,
        chain: bscTestnet,
        nonce,
        gas: 21_000n,
        gasPrice: await fee(),
      });
      tx.broadcast = true;
      bumpNonce(w.account.address);
      await waitOk(hash, 'dust');
      return hash;
    });
  const userDecrypt = async (w, handle, contract = SOTTO.rfq) =>
    rpcRetry(
      'user decrypt',
      async () => {
        const clear = await w.sdk.decryption.decryptValues([{ encryptedValue: handle, contractAddress: contract }]);
        return BigInt(clear[handle]);
      },
      { maxAttempts: 6, retryIf: (e) => e?.code !== 'NOT_ENTITLED' },
    );
  const confBal = (sdk, address) =>
    confidentialBalance(sdk, address, SOTTO.cusdc, {
      attempts: 6,
      retryDelayMs: 8000,
      log: (s) => log(`    ${s}`),
    });

  const escrowAddress = await read(SOTTO.rfq, ABI, 'escrow');
  const rfqCountBefore = await read(SOTTO.rfq, ABI, 'rfqCount');
  log(`    escrow ${escrowAddress}; rfqCount before ${rfqCountBefore}`);
  evidence.escrow = escrowAddress;

  // 3. Gas dust for the participating wallets (owner pays, over the mixnet).
  {
    const getBal = (address) => rpcRetry('getBalance', () => publicClient.getBalance({ address }));
    const ownerBal = await getBal(owner.account.address);
    log(`[1] gas check: owner ${formatEther(ownerBal)} tBNB`);
    for (const w of [buyer, ...sellers, agent]) {
      const bal = await getBal(w.account.address);
      const label = w === buyer ? 'buyer' : w === agent ? 'agent' : `seller ${w.name}`;
      if (bal < GAS_FLOOR) {
        const hash = await transfer(owner, w.account.address, GAS_TOPUP);
        log(`    topped up ${label} ${w.account.address} with ${formatEther(GAS_TOPUP)} tBNB (${hash})`);
      } else {
        log(`    ${label} has ${formatEther(bal)} tBNB`);
      }
    }
    const after = await getBal(owner.account.address);
    log(`    owner after dust: ${formatEther(after)} tBNB`);
    if (after < parseEther('0.0002')) throw new Error('owner balance too low for attest/close/finalize');
  }

  // 4. ERC-8004 identity: register the agent once on the canonical BSC testnet Identity Registry.
  log('[2] agent ERC-8004 identity');
  let state = loadAgentState(AGENT_STATE_FILE);
  const identityRes = await ensureAgentIdentity({
    read,
    send: ercSend(agent),
    owner: agent.account.address,
    state,
    saveState: saveAgentState,
    image: 'https://sotto-eight-iota.vercel.app/icon.svg',
    log: (s) => log(`    ${s}`),
  });
  state = loadAgentState(AGENT_STATE_FILE);
  const agentId = BigInt(identityRes.agentId);
  evidence.agent = { address: agent.account.address, agentId: Number(agentId), registry: ERC8004.agentRegistry };
  txs.agentRegister = state.txs?.register;
  txs.agentSetAgentURI = state.txs?.setAgentURI;

  // 5. Buyer funds: top up confidential balance if short, approve escrow as operator.
  let buyerBalBefore;
  const wrapped = buyer.sdk.createWrappedToken(SOTTO.cusdc);
  {
    log('[3] buyer confidential balance + operator check');
    buyerBalBefore = await confBal(buyer.sdk, buyer.account.address);
    log(`    buyer cUSDCMock balance ${fmt(buyerBalBefore)}`);
    if (buyerBalBefore < BUDGET) {
      const need = BUDGET - buyerBalBefore + usd(10);
      await send(buyer, SOTTO.usdc, 'mint', [buyer.account.address, need], ERC20_ABI);
      const shielded = await wrapped.shield(need);
      if (shielded.receipt.status !== 'success') throw new Error(`shield reverted: ${shielded.txHash}`);
      txs.buyerShield = shielded.txHash;
      forgetNonce(buyer.account.address); // the SDK sent this one without our nonce map
      log(`    shielded ${fmt(need)} USDCMock -> cUSDCMock (${shielded.txHash})`);
      buyerBalBefore = await confBal(buyer.sdk, buyer.account.address);
      log(`    buyer cUSDCMock balance now ${fmt(buyerBalBefore)}`);
    }
    const isOp = await read(SOTTO.cusdc, CONF_TOKEN_ABI, 'isOperator', [buyer.account.address, escrowAddress]);
    if (!isOp) await send(buyer, SOTTO.cusdc, 'setOperator', [escrowAddress, MAX_UINT48], CONF_TOKEN_ABI);
    else log('    escrow already an operator for the buyer');
    if (buyerBalBefore < BUDGET) throw new Error('buyer confidential balance is short of the budget');
  }
  const agentBalBefore = await confBal(agent.sdk, agent.account.address);
  log(`    agent cUSDCMock balance before the deal: ${fmt(agentBalBefore)} (decrypted by the agent only)`);

  // 6. Encrypt inputs (buyer budget + weights, two scripted seller bids) through the SDK relayer.
  const encryptWithRetry = async (label, w, values) => {
    for (let attempt = 1; ; attempt++) {
      try {
        return await w.sdk.encrypt({ values, contractAddress: SOTTO.rfq, userAddress: w.account.address });
      } catch (e) {
        const text = errorText(e);
        if (attempt < 6) {
          log(`    encrypt ${label} failed (${text.slice(0, 110)}); retry ${attempt}/5 in ${5 * attempt}s`);
          await sleep(5000 * attempt);
          continue;
        }
        throw e;
      }
    }
  };
  log('[4] encrypting buyer inputs + 2 scripted seller bids via the Zama relayer over the mixnet');
  const tEnc = Date.now();
  // One at a time: each input-proof upload is large, and concurrent uploads over one mixnet
  // tunnel compete for the same circuit and tend to time out together.
  const buyerEnc = await encryptWithRetry('buyer', buyer, [
    { type: 'euint64', value: BUDGET },
    { type: 'euint64', value: W_PRICE },
    { type: 'euint64', value: W_SPEED },
  ]);
  const sellerEncs = [];
  for (const s of sellers) {
    sellerEncs.push(
      await encryptWithRetry(`seller ${s.name}`, s, [
        { type: 'euint64', value: s.price },
        { type: 'euint64', value: s.days },
      ]),
    );
  }
  timings.encryptBuyerAndRivalsMs = Date.now() - tEnc;
  log(`    encrypted 3 inputs in ${(timings.encryptBuyerAndRivalsMs / 1000).toFixed(1)}s`);

  // 7. Buyer posts the RFQ.
  log('[5] buyer.createRfq (escrow pulls the encrypted budget)');
  const nowBlock = await getBlock();
  const deadline = nowBlock.timestamp + DEADLINE_SECONDS;
  evidence.deadline = new Date(Number(deadline) * 1000).toISOString();
  await send(buyer, SOTTO.rfq, 'createRfq', [...buyerEnc.encryptedValues, buyerEnc.inputProof, deadline]);
  const id = (await read(SOTTO.rfq, ABI, 'rfqCount')) - 1n;
  evidence.rfqId = Number(id);
  log(`    rfq #${id}, deadline ${evidence.deadline} (${DEADLINE_SECONDS}s from block ${nowBlock.number})`);
  const created = await read(SOTTO.rfq, ABI, 'getRfq', [id]);
  log(`    funding=${created.funding} budgetHandle=${created.budgetHandle}`);

  // 8. Funding attestation.
  log('[6] KMS public-decrypts the funding bit; owner relays attestFunding');
  const fundPub = await owner.sdk.decryption.decryptPublicValues([created.fundingOkHandle]);
  const rawFund = Object.values(fundPub.clearValues)[0];
  const funded = rawFund === true || rawFund === 1n || rawFund === 1 || rawFund === '1' || rawFund === 'true';
  log(`    funding bit = ${String(rawFund)} -> ${funded ? 'FUNDED' : 'UNFUNDED'}`);
  if (!funded) throw new Error('funding bit came back false');
  await send(owner, SOTTO.rfq, 'attestFunding', [
    id,
    [created.fundingOkHandle],
    fundPub.abiEncodedClearValues,
    fundPub.decryptionProof,
  ]);

  // 9. Scripted sellers bid.
  log('[7] scripted sellers submit sealed bids');
  for (let i = 0; i < sellers.length; i++) {
    log(`    seller ${sellers[i].name} (price ${fmt(sellers[i].price)}, ${sellers[i].days} days)`);
    await send(sellers[i], SOTTO.rfq, 'submitBid', [id, ...sellerEncs[i].encryptedValues, sellerEncs[i].inputProof]);
  }

  // 10. The agent's real code path: read the RFQ, price from its private model, encrypt, submit.
  log('[8] agent watches the RFQ, prices from its private cost model, encrypts and submits one sealed bid');
  const tBid = Date.now();
  const block = await getBlock();
  const bid = await placeBid({
    read,
    send: ercSend(agent),
    blockTimestamp: Number(block.timestamp),
    sdk: agent.sdk,
    account: agent.account,
    abi: ABI,
    rfq: SOTTO.rfq,
    rfqId: id,
    model,
    log: (s) => log(`    ${s}`),
  });
  timings.agentBidMs = Date.now() - tBid;
  txs.agentBid = bid.txHash;
  evidence.agent.bid = {
    index: bid.index,
    price: bid.price.toString(),
    priceCusdc: fmt(bid.price),
    days: Number(bid.days),
    txHash: bid.txHash,
    gasUsed: bid.gasUsed,
  };
  if (bid.index !== EXPECTED_AGENT_INDEX)
    throw new Error(`expected agent bid index ${EXPECTED_AGENT_INDEX}, got ${bid.index}`);

  // 11. Wait for the deadline, close, public-decrypt the winner index, finalizeReveal.
  log('[9] waiting for the deadline');
  for (;;) {
    const left = Number(deadline) - Number((await getBlock()).timestamp);
    if (left <= 0) break;
    log(`    ${left}s remaining`);
    await sleep(Math.min(8000, left * 1000 + 250));
  }

  log('[10] owner.close() : encrypted scoring + budget gate + argmin over 3 sealed bids');
  await send(owner, SOTTO.rfq, 'close', [id]);
  const view = await read(SOTTO.rfq, ABI, 'getRfq', [id]);
  log(`    winnerIdxHandle=${view.winnerIdxHandle}`);

  log('[11] KMS public-decrypts the winner index; owner relays finalizeReveal');
  const pub = await owner.sdk.decryption.decryptPublicValues([view.winnerIdxHandle]);
  const winnerIndex = Number(Object.values(pub.clearValues)[0]);
  log(`    winner index = ${winnerIndex}`);
  const revealReceipt = await send(owner, SOTTO.rfq, 'finalizeReveal', [
    id,
    [view.winnerIdxHandle],
    pub.abiEncodedClearValues,
    pub.decryptionProof,
  ]);
  txs.finalizeReveal = revealReceipt.transactionHash;

  // 12. Verify settlement and bloom filters (ACL) as the agent, buyer, losing sellers and owner.
  log('[12] verifying settlement, ACL and decryption denials');
  const after = await read(SOTTO.rfq, ABI, 'getRfq', [id]);
  const depositAfterSettle = await read(escrowAddress, ESCROW_ABI, 'getDeposit', [id]);
  const revealedEv = parseEventLogs({ abi: ABI, logs: revealReceipt.logs, eventName: 'RfqRevealed' })[0];
  const paidEv = parseEventLogs({ abi: ESCROW_ABI, logs: revealReceipt.logs, eventName: 'WinnerPaid' })[0];
  const winningHandle = await read(SOTTO.rfq, ABI, 'winnerPriceHandle', [id]);
  const losingHandle = (await read(SOTTO.rfq, ABI, 'getBid', [id, 0]))[1];
  const agentBalHandleBefore = await read(SOTTO.cusdc, CONF_TOKEN_ABI, 'confidentialBalanceOf', [
    agent.account.address,
  ]);

  const acl = {
    priceReadableByBuyer: await read(SOTTO.rfq, ABI, 'isPriceReadable', [
      id,
      EXPECTED_AGENT_INDEX,
      buyer.account.address,
    ]),
    priceReadableByAgent: await read(SOTTO.rfq, ABI, 'isPriceReadable', [
      id,
      EXPECTED_AGENT_INDEX,
      agent.account.address,
    ]),
    priceReadableByOwner: await read(SOTTO.rfq, ABI, 'isPriceReadable', [
      id,
      EXPECTED_AGENT_INDEX,
      owner.account.address,
    ]),
    priceReadableBySellerA: await read(SOTTO.rfq, ABI, 'isPriceReadable', [
      id,
      EXPECTED_AGENT_INDEX,
      sellers[0].account.address,
    ]),
    priceReadableBySellerB: await read(SOTTO.rfq, ABI, 'isPriceReadable', [
      id,
      EXPECTED_AGENT_INDEX,
      sellers[1].account.address,
    ]),
    losingReadableByAgent: await read(SOTTO.rfq, ABI, 'isPriceReadable', [id, 0, agent.account.address]),
    budgetReadableByAgent: await read(SOTTO.rfq, ABI, 'isBudgetReadable', [id, agent.account.address]),
    budgetReadableByOwner: await read(SOTTO.rfq, ABI, 'isBudgetReadable', [id, owner.account.address]),
  };
  for (const [k, v] of Object.entries(acl)) log(`    ACL ${v ? 'ALLOW' : 'DENY '} ${k}`);

  // A denial only counts if the relayer actually answered NOT_ENTITLED.
  const denied = async (label, fn) => {
    try {
      const v = await fn();
      log(`    [FAIL] ${label}: unexpectedly decrypted ${v}`);
      return false;
    } catch (e) {
      const code = e?.code ?? e?.name ?? 'error';
      if (code !== 'NOT_ENTITLED') {
        log(`    [FAIL] ${label}: expected NOT_ENTITLED, got ${code}: ${errorText(e).slice(0, 120)}`);
        return false;
      }
      log(`    [ok] denied: ${label} (NOT_ENTITLED)`);
      return true;
    }
  };

  const agentPrice = await userDecrypt(agent, winningHandle);
  const buyerPrice = await userDecrypt(buyer, winningHandle);
  log(`    agent decrypted the winning price = ${fmt(agentPrice)}; buyer decrypted = ${fmt(buyerPrice)}`);

  const denials = [
    await denied('seller A decrypting the winning price', () => userDecrypt(sellers[0], winningHandle)),
    await denied('seller B decrypting the winning price', () => userDecrypt(sellers[1], winningHandle)),
    await denied('owner decrypting the winning price', () => userDecrypt(owner, winningHandle)),
    await denied('agent decrypting losing bid idx 0 (seller A)', () => userDecrypt(agent, losingHandle)),
    await denied('buyer decrypting the agent cUSDCMock balance handle', () =>
      userDecrypt(buyer, agentBalHandleBefore, SOTTO.cusdc),
    ),
    await denied('owner decrypting the agent cUSDCMock balance handle', () =>
      userDecrypt(owner, agentBalHandleBefore, SOTTO.cusdc),
    ),
  ];

  const buyerBalAfter = await confBal(buyer.sdk, buyer.account.address);
  const agentBalAfter = await confBal(agent.sdk, agent.account.address);
  log(
    `    buyer cUSDCMock ${fmt(buyerBalBefore)} -> ${fmt(buyerBalAfter)}; agent cUSDCMock ${fmt(agentBalBefore)} -> ${fmt(agentBalAfter)}`,
  );
  log(`    agent's settled balance handle (ACL: agent only): ${agentBalHandleBefore}`);

  // 13. ERC-8004 reputation: the BUYER records the completed deal (the agent cannot rate itself).
  log('[13] ERC-8004 reputation: buyer records the completed deal');
  let selfFeedbackBlocked = false;
  try {
    await rpcRetry(
      'self-feedback simulation',
      () =>
        publicClient.simulateContract({
          address: ERC8004.reputationRegistry,
          abi: REPUTATION_ABI,
          functionName: 'giveFeedback',
          args: [
            agentId,
            100,
            0,
            ERC8004.feedbackTag,
            'won',
            `${ERC8004.agentRegistry}/rfq/${Number(id)}`,
            encodeDataUri({ test: true }),
            zeroHash,
          ],
          account: agent.account,
        }),
      { maxAttempts: 6, retryIf: (e, text) => !/revert|Self-feedback not allowed/i.test(text) },
    );
    log('    [FAIL] agent self-feedback simulation unexpectedly succeeded');
  } catch (e) {
    const text = errorText(e);
    selfFeedbackBlocked = /Self-feedback not allowed/i.test(text);
    log(
      `    agent self-feedback attempt: ${selfFeedbackBlocked ? 'rejected (Self-feedback not allowed)' : `unexpected revert: ${text.slice(0, 120)}`}`,
    );
  }
  const repBefore = await readReputation({ read, agentId });
  const lastIndexBefore = repBefore.perClient.find(
    (c) => c.client.toLowerCase() === buyer.account.address.toLowerCase(),
  )?.lastIndex;
  const feedback = await recordDeal({ send: ercSend(buyer), agentId, rfqId: id, value: 100, outcome: 'won' });
  txs.feedback = feedback.txHash;
  const repAfter = await readReputation({ read, agentId });
  const lastIndex = await read(ERC8004.reputationRegistry, REPUTATION_ABI, 'getLastIndex', [
    agentId,
    buyer.account.address,
  ]);
  const fb = await read(ERC8004.reputationRegistry, REPUTATION_ABI, 'readFeedback', [
    agentId,
    buyer.account.address,
    lastIndex,
  ]);
  const feedbackIndex = Number(lastIndex);
  log(
    `    buyer ${buyer.account.address} recorded deal RFQ #${id} for agentId ${agentId}: feedback index ${feedbackIndex}, tx ${feedback.txHash}`,
  );
  log(
    `    public deal count ${repBefore.dealCount} -> ${repAfter.dealCount}; summary value ${repAfter.summaryValue} (decimals ${repAfter.summaryValueDecimals})`,
  );
  log(`    readFeedback: value=${fb[0]} decimals=${fb[1]} tag1=${fb[2]} tag2=${fb[3]} revoked=${fb[4]}`);
  evidence.reputation = {
    before: repBefore,
    after: repAfter,
    feedback: {
      txHash: feedback.txHash,
      client: feedback.client ?? buyer.account.address,
      feedbackIndex,
      value: feedback.value,
      valueDecimals: feedback.valueDecimals,
      tag1: feedback.tag1,
      tag2: feedback.tag2,
      endpoint: feedback.endpoint,
      feedbackHash: feedback.feedbackHash,
      feedback: feedback.feedback,
    },
    lastIndex: feedbackIndex,
    lastIndexBefore: lastIndexBefore ?? 0,
    readBack: { value: String(fb[0]), valueDecimals: Number(fb[1]), tag1: fb[2], tag2: fb[3], isRevoked: fb[4] },
    selfFeedbackBlocked,
  };

  // 14. Withdraw: the agent unshields its cUSDCMock proceeds to public USDCMock through the wrapper.
  evidence.withdraw = { attempted: WITHDRAW, ok: null, error: null };
  let agentCusdcFinal = agentBalAfter;
  let agentUsdcBefore = 0n;
  let agentUsdcAfter = 0n;
  if (WITHDRAW) {
    log('[14] agent withdraws: unshield cUSDCMock -> finalize -> public USDCMock');
    try {
      agentUsdcBefore = await read(SOTTO.usdc, ERC20_ABI, 'balanceOf', [agent.account.address]);
      const w = await withdrawProceeds({ sdk: agent.sdk, read, account: agent.account, log: (s) => log(`    ${s}`) });
      forgetNonce(agent.account.address); // the SDK sent the operator/unwrap/finalize txs
      agentUsdcAfter = await read(SOTTO.usdc, ERC20_ABI, 'balanceOf', [agent.account.address]);
      agentCusdcFinal = await confBal(agent.sdk, agent.account.address);
      txs.agentSetOperator = w.operatorTxHash ?? undefined;
      txs.unwrapRequest = w.unwrapTxHash;
      txs.unwrapFinalize = w.finalizeTxHash;
      evidence.withdraw = {
        attempted: true,
        ok: true,
        error: null,
        amount: w.amount.toString(),
        amountCusdc: fmt(w.amount),
        cusdcBalanceBefore: w.balanceBefore.toString(),
        cusdcBalanceAfter: w.balanceAfter.toString(),
        usdcBefore: w.usdcBefore.toString(),
        usdcAfter: w.usdcAfter.toString(),
        operatorTxHash: w.operatorTxHash,
        unwrapTxHash: w.unwrapTxHash,
        finalizeTxHash: w.finalizeTxHash,
        finalizeGasUsed: w.finalizeGasUsed,
        recoveredFrom: w.recoveredFrom ?? null,
      };
      log(
        `    agent public USDCMock ${fmt(agentUsdcBefore)} -> ${fmt(agentUsdcAfter)}; cUSDCMock left ${fmt(agentCusdcFinal)}`,
      );
    } catch (e) {
      const text = errorText(e);
      evidence.withdraw.ok = false;
      evidence.withdraw.error = text.slice(0, 300);
      log(`    [FAIL] withdraw failed: ${text.slice(0, 220)}`);
    }
  } else {
    log("[14] withdraw skipped (--no-withdraw): proceeds stay in the agent's encrypted cUSDCMock balance");
  }

  // 15. Read back the ERC-8004 identity + reputation.
  const identity = await readIdentity({ read, agentId });
  evidence.agent.identity = {
    owner: identity.owner,
    agentWallet: identity.agentWallet,
    registration: identity.registration,
  };
  const storedAgentBid = await read(SOTTO.rfq, ABI, 'getBid', [id, 2]);
  const sellerABalHandle = await read(SOTTO.cusdc, CONF_TOKEN_ABI, 'confidentialBalanceOf', [
    sellers[0].account.address,
  ]);
  const sellerBBalHandle = await read(SOTTO.cusdc, CONF_TOKEN_ABI, 'confidentialBalanceOf', [
    sellers[1].account.address,
  ]);

  // 16. Close the tunnel; the detector asserts zero app-phase bypasses.
  const summary = await app.close();
  log(
    `[15] bypass detector: ${summary.bypasses === 0 ? 'CLEAN' : 'FAILED'} (bypasses=${summary.bypasses}, appSockets=${summary.appSockets}, setup endpoints: ${summary.setupEndpoints.join(', ')})`,
  );
  log(`     mixnet fetch calls: ${app.calls.length}, blocked non-allowlisted requests: ${app.blocked.length}`);
  for (const b of app.blocked) log(`       refused: ${b.url} (${b.message.slice(0, 120)})`);

  const regDoc = identity.registration;
  const withdrawOk =
    !WITHDRAW ||
    (evidence.withdraw.ok === true && agentUsdcAfter - agentUsdcBefore === plan.price && agentCusdcFinal === 0n);

  const checks = {
    'rfq id matches': Number(id) === Number(rfqCountBefore),
    'funding attested + funded': funded && after.funding === 1,
    'escrow deposit settled (state 4)': Number(depositAfterSettle[3]) === 4,
    '3 sealed bids (A, B, agent)': Number(after.bidCount) === 3,
    'agent bid stored at index 2 for the agent wallet':
      bid.index === EXPECTED_AGENT_INDEX && storedAgentBid[0].toLowerCase() === agent.account.address.toLowerCase(),
    'winner index is 2 (the agent)':
      winnerIndex === EXPECTED_AGENT_INDEX && Number(after.winnerIndex) === EXPECTED_AGENT_INDEX,
    'winner address is the agent': after.winner.toLowerCase() === agent.account.address.toLowerCase(),
    'RfqRevealed + WinnerPaid emitted': Boolean(revealedEv) && Boolean(paidEv),
    'winning price = the agent private-model price': agentPrice === plan.price && buyerPrice === plan.price,
    'winning price readable by buyer and agent only':
      acl.priceReadableByBuyer &&
      acl.priceReadableByAgent &&
      !acl.priceReadableByOwner &&
      !acl.priceReadableBySellerA &&
      !acl.priceReadableBySellerB,
    'agent cannot read the losing bid or the budget':
      !acl.losingReadableByAgent && !acl.budgetReadableByAgent && !acl.budgetReadableByOwner,
    'buyer paid exactly the winning price': buyerBalBefore - buyerBalAfter === plan.price,
    'agent received exactly the winning price in cUSDCMock': agentBalAfter - agentBalBefore === plan.price,
    'losing sellers hold no ciphertext balance': sellerABalHandle === zeroHash && sellerBBalHandle === zeroHash,
    [`all ${denials.length} live decryption denials held`]: denials.every(Boolean),
    'ERC-8004 identity: agent wallet owns the agentId':
      identity.owner.toLowerCase() === agent.account.address.toLowerCase(),
    'ERC-8004 registration file names this agentId + registry':
      regDoc?.registrations?.[0]?.agentId === Number(agentId) &&
      regDoc?.registrations?.[0]?.agentRegistry === ERC8004.agentRegistry,
    'ERC-8004 agent self-feedback rejected (buyer-only reputation)': selfFeedbackBlocked,
    [`ERC-8004 buyer feedback recorded (deal count ${repBefore.dealCount} -> ${repAfter.dealCount})`]:
      repAfter.dealCount === repBefore.dealCount + 1 &&
      repAfter.clients.length === repAfter.dealCount &&
      repAfter.clients.some((c) => c.toLowerCase() === buyer.account.address.toLowerCase()) &&
      feedbackIndex === (lastIndexBefore ?? 0) + 1,
    'ERC-8004 feedback reads back: 100, 0 decimals, sotto-rfq/won, not revoked':
      fb[0] === 100n && Number(fb[1]) === 0 && fb[2] === ERC8004.feedbackTag && fb[3] === 'won' && fb[4] === false,
    'ERC-8004 feedback discloses no price or amount': !/797|950|980|1000|\bprice\b.*\d|\bamount\b.*\d/i.test(
      JSON.stringify(feedback.feedback),
    ),
    [WITHDRAW
      ? 'withdraw: agent unshielded exactly the settlement to public USDCMock (cUSDC left 0)'
      : 'withdraw skipped by flag (proceeds stay in encrypted cUSDCMock)']: withdrawOk,
    'bypass detector clean (0 app-phase bypasses)': summary.bypasses === 0,
  };
  for (const [k, v] of Object.entries(checks)) log(`  ${v ? '[ok]' : '[FAIL]'} ${k}`);
  const passed = Object.values(checks).every(Boolean);

  evidence.passed = passed;
  evidence.checks = checks;
  evidence.txList = txList;
  evidence.txs = txs;
  evidence.timingsMs = { total: Date.now() - t0, ...timings };
  evidence.detector = summary;
  evidence.mixnetCalls = app.calls.length;
  evidence.blocked = app.blocked;
  evidence.privacy = {
    costModel: 'private to the agent: model inputs are not written on chain and not included in this evidence file',
    sealedBid: 'submitted as ciphertext; only buyer and winner hold ACL access to the winning price handle',
    dealVolume: `kept as the agent's cUSDCMock balance handle ${agentBalHandleBefore} (ACL: agent only); the ERC-8004 feedback entry carries no amount`,
    withdrawNote: WITHDRAW
      ? 'after settlement the agent unshields to the public USDCMock ERC-20, so the withdrawn amount is public on USDCMock from that transaction on'
      : 'not withdrawn in this run: the volume stays encrypted in cUSDCMock',
  };

  log(
    passed
      ? `PASS: agent won RFQ #${id} over the Nym mixnet, 0 bypasses, ${app.calls.length} mixnet requests, ${((Date.now() - t0) / 1000).toFixed(0)}s total`
      : `FAIL: agent RFQ #${id} checks failed`,
  );

  if (SAVE) {
    mkdirSync('evidence/nym', { recursive: true });
    writeFileSync('evidence/nym/agent-rfq.json', JSON.stringify(evidence, null, 2) + '\n');
    writeFileSync('evidence/nym/agent-rfq.log', lines.join('\n') + '\n');
    console.log('saved evidence/nym/agent-rfq.json + evidence/nym/agent-rfq.log');
  }
  return passed;
}

main()
  .then((ok) => {
    process.exit(ok ? 0 : 1);
  })
  .catch((e) => {
    console.error('agent demo run failed:', e?.shortMessage ?? e?.message ?? e);
    if (e?.cause) console.error('  cause:', e.cause?.shortMessage ?? e.cause?.message ?? e.cause);
    console.error(lines.slice(-15).join('\n'));
    process.exit(1);
  });
