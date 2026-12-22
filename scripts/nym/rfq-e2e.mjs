#!/usr/bin/env node
// GATE D: one complete funded sealed-bid RFQ on BSC testnet, every request through the Nym mixnet.
//   node scripts/nym/rfq-e2e.mjs [--deadline 210] [--key-cache .cache/nym/fhe-key-97] [--save]
//
// Reuses the live SottoRFQ(cUSDCMock) deployment and the existing buyer / seller wallets.
// Flow (all RPC, relayer, KMS and S3 traffic over the mixnet, global fetch fail-closed):
//   buyer encrypts budget + weights, posts the RFQ (escrow pulls the budget ciphertext)
//   KMS public-decrypts the funding bit, anyone relays attestFunding
//   3 sellers encrypt and submit sealed bids
//   deadline passes, close() scores every bid in FHE and gates on the budget
//   KMS public-decrypts the winner index, finalizeReveal() pays the winner and refunds change
//   ACL + decryption denials verified as buyer, winner, losing seller and owner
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
  formatUnits,
  parseEther,
  parseEventLogs,
  parseUnits,
  zeroHash,
} from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { bscTestnet } from 'viem/chains';

import { asSdkKey, DEFAULT_KEY_CACHE, getFheKeyOverMixnet } from './fhe-key.mjs';
import { ALLOWED_HOSTS, enterMixnetApp, withMixnetChain } from './transport.mjs';

if (existsSync('.env')) {
  for (const line of readFileSync('.env', 'utf8').split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2];
  }
}
const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : fallback;
};
const SAVE = process.argv.includes('--save');
const DEADLINE_SECONDS = BigInt(arg('deadline', '210'));
const KEY_CACHE = arg('key-cache', DEFAULT_KEY_CACHE);

const RPC = process.env.BSC_TESTNET_RPC_URL ?? 'https://bsc-testnet-rpc.publicnode.com';
const SOTTO_RFQ = '0x088a1c5d93a06fe43a28dfbf3b845d34e4a842d3';
const CUSDCMOCK = '0xbD875FBC6048461f703691793049Da082CeF9e78';
const USDCMOCK = '0xF468c93b4F9c5Fc72698d0674B7C5c61ceD124DC';
const PK = process.env.BSC_TESTNET_PRIVATE_KEY;
if (!PK) throw new Error('BSC_TESTNET_PRIVATE_KEY missing');

const ABI = JSON.parse(readFileSync('artifacts/contracts/SottoRFQ.sol/SottoRFQ.json', 'utf8')).abi;
const ESCROW_ABI = JSON.parse(readFileSync('artifacts/contracts/SottoEscrow.sol/SottoEscrow.json', 'utf8')).abi;
const ERC20_ABI = [
  { type: 'function', name: 'mint', stateMutability: 'nonpayable', inputs: [{ name: 'to', type: 'address' }, { name: 'amount', type: 'uint256' }], outputs: [] },
];
const CONF_TOKEN_ABI = [
  { type: 'function', name: 'setOperator', stateMutability: 'nonpayable', inputs: [{ name: 'operator', type: 'address' }, { name: 'until', type: 'uint48' }], outputs: [] },
  { type: 'function', name: 'isOperator', stateMutability: 'view', inputs: [{ name: 'holder', type: 'address' }, { name: 'spender', type: 'address' }], outputs: [{ name: '', type: 'bool' }] },
  { type: 'function', name: 'confidentialBalanceOf', stateMutability: 'view', inputs: [{ name: 'account', type: 'address' }], outputs: [{ name: '', type: 'bytes32' }] },
];

const usd = (n) => parseUnits(String(n), 6);
const fmt = (units) => formatUnits(units, 6);
const BUDGET = usd(1000);
const W_PRICE = 60n;
const W_SPEED = 40n;
const MAX_UINT48 = (1n << 48n) - 1n;
const SELLERS = [
  { name: 'A', price: usd(950), days: 20n }, // 60*950 + 40*20 = 57,800
  { name: 'B', price: usd(980), days: 5n },  // 60*980 + 40*5  = 59,000
  { name: 'C', price: usd(900), days: 30n }, // 60*900 + 40*30 = 55,200, winner
];
const EXPECTED_WINNER = 2;
const EXPECTED_PRICE = usd(900);
const GAS_FLOOR = parseEther('0.0003');
const GAS_TOPUP = parseEther('0.0004');

const lines = [];
const t0 = Date.now();
const log = (s = '') => {
  const line = `[+${((Date.now() - t0) / 1000).toFixed(1)}s] ${s}`;
  console.log(line);
  lines.push(line);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const timings = {};
const txs = {};
const evidence = { kind: 'gate-d-e2e-rfq-over-mixnet', at: new Date().toISOString(), network: 'bsc-testnet', contract: SOTTO_RFQ };

async function main() {
  // 1. Tunnel up + FHE key.
  const app = await enterMixnetApp({
    allowHosts: [...new Set([...ALLOWED_HOSTS, new URL(RPC).hostname])],
    quiet: true,
  });
  log(`[0] Nym tunnel ready in ${app.setupSeconds.toFixed(1)}s; key cache ${KEY_CACHE}`);

  // Key fetches go through the same fail-closed guard as every other app-phase request.
  const mixKey = await getFheKeyOverMixnet({ mixFetch: app.fetch, cachePrefix: KEY_CACHE, log: (s) => log(s.trim()) });
  log(`    FHE key: ${mixKey.fromCache ? 'disk cache (originally fetched over the mixnet)' : 'fetched cold over the mixnet'}${mixKey.meta?.fetchSeconds ? `, cold fetch ${mixKey.meta.fetchSeconds}s` : ''}`);
  evidence.fheKey = { fromCache: Boolean(mixKey.fromCache), fetchSeconds: mixKey.meta?.fetchSeconds ?? null, meta: mixKey.meta ?? null };

  // 2. Clients: every transport is the mixnet transport.
  const transport = app.transport(RPC);
  const publicClient = createPublicClient({ chain: bscTestnet, transport });
  const chain = withMixnetChain(bscFhe, RPC);

  const makeWallet = (account) => {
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

  const wallets = JSON.parse(readFileSync('.sotto-wallets.json', 'utf8'));
  const owner = makeWallet(privateKeyToAccount(PK));
  const buyer = makeWallet(privateKeyToAccount(wallets.buyer));
  const sellers = SELLERS.map((s, i) => ({ ...s, ...makeWallet(privateKeyToAccount(wallets.sellers[i])) }));

  const read = (address, abi, functionName, args = []) => publicClient.readContract({ address, abi, functionName, args });
  const waitOk = async (hash, label) => {
    const receipt = await publicClient.waitForTransactionReceipt({ hash, timeout: 180_000 });
    if (receipt.status !== 'success') throw new Error(`${label} reverted: ${hash}`);
    return receipt;
  };
  // Nonces are tracked per wallet and every fee field is pinned, so a load-balanced RPC backend
  // cannot serve a stale nonce. A full public txpool ("txpool is full") rejects before broadcast,
  // so retrying that error is safe; anything after a broadcast is never retried.
  const nonces = new Map();
  let gasPrice = null;
  const errorText = (e) => {
    const parts = [];
    for (let c = e, d = 0; c && d < 5; d++, c = c.cause) parts.push(c.shortMessage ?? c.details ?? c.message ?? String(c));
    return parts.join(' <- ');
  };
  const nextNonce = async (address) => {
    const key = address.toLowerCase();
    if (!nonces.has(key)) nonces.set(key, await publicClient.getTransactionCount({ address, blockTag: 'latest' }));
    return nonces.get(key);
  };
  const bumpNonce = (address) => nonces.set(address.toLowerCase(), nonces.get(address.toLowerCase()) + 1);
  const forgetNonce = (address) => nonces.delete(address.toLowerCase());
  const fee = async () => (gasPrice ??= await publicClient.getGasPrice());
  // Match words, not a bare "429": a signed transaction hex or request id can contain 429.
  const retryable = /txpool is full|rate limit|too many requests|429 too many/i;
  // Retry only failures that happen BEFORE a transaction is broadcast. Once a hash exists the
  // nonce has been bumped, so a retry would broadcast a second, different transaction.
  const withTxRetry = async (label, fn) => {
    for (let attempt = 1; ; attempt++) {
      const tx = { broadcast: false };
      try {
        return await fn(tx);
      } catch (e) {
        const text = errorText(e);
        if (!tx.broadcast && attempt < 6 && retryable.test(text)) {
          log(`    ${label}: ${text.slice(0, 90)}; retry ${attempt}/5 in ${3 * attempt}s`);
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
      txs[functionName] = hash;
      log(`    tx ${functionName}: ${hash} (gas ${receipt.gasUsed}, block ${receipt.blockNumber}, nonce ${nonce})`);
      return receipt;
    });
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
  const userDecrypt = async (w, handle) => {
    const clear = await w.sdk.decryption.decryptValues([{ encryptedValue: handle, contractAddress: SOTTO_RFQ }]);
    return BigInt(clear[handle]);
  };

  const escrowAddress = await read(SOTTO_RFQ, ABI, 'escrow');
  const rfqCountBefore = await read(SOTTO_RFQ, ABI, 'rfqCount');
  log(`    escrow ${escrowAddress}; rfqCount before ${rfqCountBefore}`);
  evidence.escrow = escrowAddress;

  // 3. Gas dust for the participating wallets (owner pays, over the mixnet).
  {
    const ownerBal = await publicClient.getBalance({ address: owner.account.address });
    log(`[1] gas check: owner ${formatEther(ownerBal)} tBNB`);
    for (const w of [buyer, ...sellers]) {
      const bal = await publicClient.getBalance({ address: w.account.address });
      const label = w === buyer ? 'buyer' : `seller ${w.name}`;
      if (bal < GAS_FLOOR) {
        const hash = await transfer(owner, w.account.address, GAS_TOPUP);
        log(`    topped up ${label} ${w.account.address} with ${formatEther(GAS_TOPUP)} tBNB (${hash})`);
      } else {
        log(`    ${label} has ${formatEther(bal)} tBNB`);
      }
    }
    const after = await publicClient.getBalance({ address: owner.account.address });
    log(`    owner after dust: ${formatEther(after)} tBNB`);
    if (after < parseEther('0.0002')) throw new Error('owner balance too low for attest/close/finalize');
  }

  // 4. Buyer funds: top up confidential balance if short, approve escrow as operator.
  let buyerBalBefore;
  const wrapped = buyer.sdk.createWrappedToken(CUSDCMOCK);
  {
    log('[2] buyer confidential balance + operator check');
    try {
      buyerBalBefore = await wrapped.balanceOf(buyer.account.address);
    } catch {
      buyerBalBefore = 0n;
    }
    log(`    buyer cUSDCMock balance ${fmt(buyerBalBefore)}`);
    if (buyerBalBefore < BUDGET) {
      const need = BUDGET - buyerBalBefore + usd(10);
      await send(buyer, USDCMOCK, 'mint', [buyer.account.address, need], ERC20_ABI);
      const shielded = await wrapped.shield(need);
      if (shielded.receipt.status !== 'success') throw new Error(`shield reverted: ${shielded.txHash}`);
      txs.shield = shielded.txHash;
      // The SDK sent this one without our nonce map, so resync before the next tracked send.
      forgetNonce(buyer.account.address);
      log(`    shielded ${fmt(need)} USDCMock -> cUSDCMock (${shielded.txHash})`);
      buyerBalBefore = await wrapped.balanceOf(buyer.account.address);
      log(`    buyer cUSDCMock balance now ${fmt(buyerBalBefore)}`);
    }
    const isOp = await read(CUSDCMOCK, CONF_TOKEN_ABI, 'isOperator', [buyer.account.address, escrowAddress]);
    if (!isOp) await send(buyer, CUSDCMOCK, 'setOperator', [escrowAddress, MAX_UINT48], CONF_TOKEN_ABI);
    else log('    escrow already an operator for the buyer');
    if (buyerBalBefore < BUDGET) throw new Error('buyer confidential balance is short of the budget');
  }
  let winnerBalBefore = 0n;
  try {
    winnerBalBefore = await sellers[EXPECTED_WINNER].sdk.createToken(CUSDCMOCK).balanceOf(sellers[EXPECTED_WINNER].account.address);
  } catch {
    winnerBalBefore = 0n;
  }
  log(`    seller C cUSDCMock balance before ${fmt(winnerBalBefore)}`);

  // 5. Encrypt inputs (buyer budget + weights, three seller bids) through the SDK relayer.
  // Encrypt is read-only client work (no chain state), so a failed round trip is safe to retry.
  const encryptWithRetry = async (label, w, values) => {
    for (let attempt = 1; ; attempt++) {
      try {
        return await w.sdk.encrypt({ values, contractAddress: SOTTO_RFQ, userAddress: w.account.address });
      } catch (e) {
        const text = errorText(e);
        if (attempt < 4) {
          log(`    encrypt ${label} failed (${text.slice(0, 110)}); retry ${attempt}/3 in ${4 * attempt}s`);
          await sleep(4000 * attempt);
          continue;
        }
        throw e;
      }
    }
  };
  log('[3] encrypting 1 buyer input + 3 seller bids via the Zama relayer over the mixnet');
  const tEnc = Date.now();
  const [buyerEnc, ...sellerEncs] = await Promise.all([
    encryptWithRetry('buyer', buyer, [
      { type: 'euint64', value: BUDGET },
      { type: 'euint64', value: W_PRICE },
      { type: 'euint64', value: W_SPEED },
    ]),
    ...sellers.map((s) =>
      encryptWithRetry(`seller ${s.name}`, s, [
        { type: 'euint64', value: s.price },
        { type: 'euint64', value: s.days },
      ]),
    ),
  ]);
  timings.encryptAllMs = Date.now() - tEnc;
  log(`    encrypted 4 inputs in ${(timings.encryptAllMs / 1000).toFixed(1)}s`);

  // 6. Buyer posts the RFQ.
  log('[4] buyer.createRfq (escrow pulls the encrypted budget)');
  const nowBlock = await publicClient.getBlock();
  const deadline = nowBlock.timestamp + DEADLINE_SECONDS;
  evidence.deadline = new Date(Number(deadline) * 1000).toISOString();
  await send(buyer, SOTTO_RFQ, 'createRfq', [...buyerEnc.encryptedValues, buyerEnc.inputProof, deadline]);
  const id = (await read(SOTTO_RFQ, ABI, 'rfqCount')) - 1n;
  evidence.rfqId = Number(id);
  log(`    rfq #${id}, deadline ${evidence.deadline} (${DEADLINE_SECONDS}s from block ${nowBlock.number})`);
  const created = await read(SOTTO_RFQ, ABI, 'getRfq', [id]);
  const depositAfterCreate = await read(escrowAddress, ESCROW_ABI, 'getDeposit', [id]);
  log(`    funding=${created.funding} depositState=${depositAfterCreate[3]} budgetHandle=${created.budgetHandle}`);

  // 7. Funding attestation.
  log('[5] KMS public-decrypts the funding bit; owner relays attestFunding');
  const fundPub = await owner.sdk.decryption.decryptPublicValues([created.fundingOkHandle]);
  const rawFund = Object.values(fundPub.clearValues)[0];
  const funded = rawFund === true || rawFund === 1n || rawFund === 1 || rawFund === '1' || rawFund === 'true';
  log(`    funding bit = ${String(rawFund)} -> ${funded ? 'FUNDED' : 'UNFUNDED'}`);
  if (!funded) throw new Error('funding bit came back false');
  await send(owner, SOTTO_RFQ, 'attestFunding', [id, [created.fundingOkHandle], fundPub.abiEncodedClearValues, fundPub.decryptionProof]);

  // 8. Sealed bids.
  log('[6] sellers submit 3 sealed bids');
  for (let i = 0; i < sellers.length; i++) {
    log(`    seller ${sellers[i].name} (price ${fmt(sellers[i].price)}, ${sellers[i].days} days)`);
    await send(sellers[i], SOTTO_RFQ, 'submitBid', [id, ...sellerEncs[i].encryptedValues, sellerEncs[i].inputProof]);
  }

  // 9. Wait for the deadline.
  log('[7] waiting for the deadline');
  for (;;) {
    const left = Number(deadline) - Number((await publicClient.getBlock()).timestamp);
    if (left <= 0) break;
    log(`    ${left}s remaining`);
    await sleep(Math.min(8000, left * 1000 + 250));
  }

  // 10. close().
  log('[8] owner.close() : encrypted scoring + budget gate + argmin');
  await send(owner, SOTTO_RFQ, 'close', [id]);
  const view = await read(SOTTO_RFQ, ABI, 'getRfq', [id]);
  log(`    winnerIdxHandle=${view.winnerIdxHandle}`);

  // 11. Public decrypt the winner index + finalizeReveal.
  log('[9] KMS public-decrypts the winner index; owner relays finalizeReveal');
  const pub = await owner.sdk.decryption.decryptPublicValues([view.winnerIdxHandle]);
  const winnerIndex = Number(Object.values(pub.clearValues)[0]);
  log(`    winner index = ${winnerIndex}`);
  const revealReceipt = await send(owner, SOTTO_RFQ, 'finalizeReveal', [id, [view.winnerIdxHandle], pub.abiEncodedClearValues, pub.decryptionProof]);
  txs.finalizeReveal = revealReceipt.transactionHash;

  // 12. Verify settlement, ACL and blindness over the mixnet.
  log('[10] verifying settlement, ACL and decryption denials');
  const after = await read(SOTTO_RFQ, ABI, 'getRfq', [id]);
  const depositAfterSettle = await read(escrowAddress, ESCROW_ABI, 'getDeposit', [id]);
  const revealedEv = parseEventLogs({ abi: ABI, logs: revealReceipt.logs, eventName: 'RfqRevealed' })[0];
  const paidEv = parseEventLogs({ abi: ESCROW_ABI, logs: revealReceipt.logs, eventName: 'WinnerPaid' })[0];
  const winningHandle = await read(SOTTO_RFQ, ABI, 'winnerPriceHandle', [id]);
  const losingHandle = (await read(SOTTO_RFQ, ABI, 'getBid', [id, 0]))[1];
  const sellerABalHandle = await read(CUSDCMOCK, CONF_TOKEN_ABI, 'confidentialBalanceOf', [sellers[0].account.address]);

  const acl = {
    priceReadableByBuyer: await read(SOTTO_RFQ, ABI, 'isPriceReadable', [id, EXPECTED_WINNER, buyer.account.address]),
    priceReadableByWinner: await read(SOTTO_RFQ, ABI, 'isPriceReadable', [id, EXPECTED_WINNER, sellers[EXPECTED_WINNER].account.address]),
    priceReadableByOwner: await read(SOTTO_RFQ, ABI, 'isPriceReadable', [id, EXPECTED_WINNER, owner.account.address]),
    priceReadableByLoser: await read(SOTTO_RFQ, ABI, 'isPriceReadable', [id, EXPECTED_WINNER, sellers[0].account.address]),
    priceReadableByLoserB: await read(SOTTO_RFQ, ABI, 'isPriceReadable', [id, EXPECTED_WINNER, sellers[1].account.address]),
    losingReadableByBuyer: await read(SOTTO_RFQ, ABI, 'isPriceReadable', [id, 0, buyer.account.address]),
    losingReadableByOwner: await read(SOTTO_RFQ, ABI, 'isPriceReadable', [id, 0, owner.account.address]),
    budgetReadableByOwner: await read(SOTTO_RFQ, ABI, 'isBudgetReadable', [id, owner.account.address]),
  };
  for (const [k, v] of Object.entries(acl)) log(`    ACL ${v ? 'ALLOW' : 'DENY '} ${k}`);

  // A denial only counts if the relayer actually answered NOT_ENTITLED. A timeout, a 5xx or a
  // wrong-handle error is a failed check, not proof of blindness.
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

  const buyerWinning = await userDecrypt(buyer, winningHandle);
  const winnerWinning = await userDecrypt(sellers[EXPECTED_WINNER], winningHandle);
  log(`    buyer decrypted winning amount = ${fmt(buyerWinning)}; winner decrypted = ${fmt(winnerWinning)}`);

  const denials = [
    await denied('owner decrypting the winning amount', () => userDecrypt(owner, winningHandle)),
    await denied('losing seller A decrypting the winning amount', () => userDecrypt(sellers[0], winningHandle)),
    await denied('losing seller B decrypting the winning amount', () => userDecrypt(sellers[1], winningHandle)),
    await denied('buyer decrypting losing bid idx 0', () => userDecrypt(buyer, losingHandle)),
    await denied('owner decrypting losing bid idx 0', () => userDecrypt(owner, losingHandle)),
    await denied('winner decrypting losing bid idx 0', () => userDecrypt(sellers[EXPECTED_WINNER], losingHandle)),
    await denied('owner decrypting the budget', () => userDecrypt(owner, after.budgetHandle)),
  ];

  const buyerBalAfter = await wrapped.balanceOf(buyer.account.address);
  const winnerBalAfter = await sellers[EXPECTED_WINNER].sdk.createToken(CUSDCMOCK).balanceOf(sellers[EXPECTED_WINNER].account.address);
  log(`    buyer balance ${fmt(buyerBalBefore)} -> ${fmt(buyerBalAfter)}; winner balance ${fmt(winnerBalBefore)} -> ${fmt(winnerBalAfter)}`);

  // 13. Close the tunnel; the detector asserts zero app-phase bypasses.
  const summary = await app.close();
  log(`[11] bypass detector: ${summary.bypasses === 0 ? 'CLEAN' : 'FAILED'} (bypasses=${summary.bypasses}, appSockets=${summary.appSockets}, setup endpoints: ${summary.setupEndpoints.join(', ')})`);
  log(`     mixnet fetch calls: ${app.calls.length}, blocked non-allowlisted requests: ${app.blocked.length}`);
  for (const b of app.blocked) log(`       refused: ${b.url} (${b.message.slice(0, 120)})`);

  const checks = {
    'rfq id matches': Number(id) === Number(rfqCountBefore),
    'funding attested + funded': funded && after.funding === 1,
    'escrow deposit settled (state 4)': Number(depositAfterSettle[3]) === 4,
    'winner index is 2 (seller C)': winnerIndex === EXPECTED_WINNER && Number(after.winnerIndex) === EXPECTED_WINNER,
    'winner address is seller C': after.winner.toLowerCase() === sellers[EXPECTED_WINNER].account.address.toLowerCase(),
    'RfqRevealed + WinnerPaid emitted': Boolean(revealedEv) && Boolean(paidEv),
    'winning price readable by buyer and winner only': buyerWinning === EXPECTED_PRICE && winnerWinning === EXPECTED_PRICE,
    'buyer paid exactly the winning price': buyerBalBefore - buyerBalAfter === EXPECTED_PRICE,
    'winner received exactly the winning price': winnerBalAfter - winnerBalBefore === EXPECTED_PRICE,
    'losing seller holds no ciphertext balance': sellerABalHandle === zeroHash,
    'ACL matches the claim':
      acl.priceReadableByBuyer &&
      acl.priceReadableByWinner &&
      !acl.priceReadableByOwner &&
      !acl.priceReadableByLoser &&
      !acl.priceReadableByLoserB &&
      !acl.losingReadableByBuyer &&
      !acl.losingReadableByOwner &&
      !acl.budgetReadableByOwner,
    [`all ${denials.length} live decryption denials held`]: denials.every(Boolean),
    'bypass detector clean (0 app-phase bypasses)': summary.bypasses === 0,
  };
  for (const [k, v] of Object.entries(checks)) log(`  ${v ? '[ok]' : '[FAIL]'} ${k}`);
  const passed = Object.values(checks).every(Boolean);

  evidence.passed = passed;
  evidence.checks = checks;
  evidence.txs = txs;
  evidence.timingsMs = { total: Date.now() - t0, ...timings };
  evidence.detector = summary;
  evidence.mixnetCalls = app.calls.length;
  evidence.totalMixnetCalls = app.calls.length;
  evidence.blocked = app.blocked;

  log(passed ? `PASS: GATE D complete RFQ #${id} over the Nym mixnet, 0 bypasses, ${app.calls.length} mixnet requests, ${((Date.now() - t0) / 1000).toFixed(0)}s total` : `FAIL: GATE D RFQ #${id} checks failed`);

  if (SAVE) {
    mkdirSync('evidence/nym', { recursive: true });
    writeFileSync('evidence/nym/e2e-rfq.json', JSON.stringify(evidence, null, 2) + '\n');
    writeFileSync('evidence/nym/e2e-rfq.log', lines.join('\n') + '\n');
    console.log('saved evidence/nym/e2e-rfq.json + evidence/nym/e2e-rfq.log');
  }
  return passed;
}

main()
  .then((ok) => {
    process.exit(ok ? 0 : 1);
  })
  .catch((e) => {
    console.error('GATE D run failed:', e?.shortMessage ?? e?.message ?? e);
    if (e?.cause) console.error('  cause:', e.cause?.shortMessage ?? e.cause?.message ?? e.cause);
    console.error(lines.slice(-15).join('\n'));
    process.exit(1);
  });
