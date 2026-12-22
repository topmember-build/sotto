#!/usr/bin/env node
// Sotto Phase 1: live funded sealed-bid procurement auction on BSC testnet (chain 97)
// through the real relayer/KMS and the real cUSDCMock (ERC-7984) token.
//
//   buyer   : mints USDCMock → shields to cUSDCMock → sets the escrow as ERC-7984 operator
//             → posts an RFQ with encrypted budget + weights. The escrow pulls the encrypted
//             budget ciphertext at creation and publishes one encrypted bit (`fundingOk`).
//   attest  : the KMS public-decrypts ONLY that bit; a permissionless attestFunding() call
//             verifies the proof on-chain, opening the RFQ (funded) or killing it (unfunded).
//   sellers : N throwaway wallets submit sealed (price, deliveryDays) bids.
//   owner   : closes after the deadline (encrypted scoring + budget gate), public-decrypts
//             ONLY the winner index, and finalizeReveal() verifies the proof on-chain and
//             settles atomically in the escrow: winner paid, buyer refunded encrypted change.
//             The owner is then DENIED decryption of every amount.
//
// Usage:
//   node scripts/sotto-testnet.mjs                      # deploy fresh SottoRFQ(cUSDCMock), 3 sellers
//   node scripts/sotto-testnet.mjs --sellers 6          # deploy fresh, 6 bids (contract maximum)
//   node scripts/sotto-testnet.mjs --reuse <addr> --sellers 6
//
// Sellers/buyer need only a dust amount of tBNB, sent by the deployer.

import { existsSync, readFileSync, writeFileSync } from 'node:fs';

import { ZamaSDK } from '@zama-fhe/sdk';
import { bscTestnet as bscFhe } from '@zama-fhe/sdk/chains';
import { node } from '@zama-fhe/sdk/node';
import { createConfig } from '@zama-fhe/sdk/viem';
import {
  createPublicClient,
  createWalletClient,
  formatEther,
  formatUnits,
  http,
  parseEther,
  parseEventLogs,
  parseUnits,
  zeroHash,
} from 'viem';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { bscTestnet } from 'viem/chains';

if (existsSync('.env')) {
  for (const line of readFileSync('.env', 'utf8').split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2];
  }
}
const RPC = process.env.BSC_TESTNET_RPC_URL ?? 'https://bsc-testnet-rpc.publicnode.com';
const PK = process.env.BSC_TESTNET_PRIVATE_KEY;
if (!PK) {
  console.error('✖ BSC_TESTNET_PRIVATE_KEY missing');
  process.exit(1);
}

const USDCMOCK = '0xF468c93b4F9c5Fc72698d0674B7C5c61ceD124DC';
const CUSDCMOCK = '0xbD875FBC6048461f703691793049Da082CeF9e78';

const RFQ = JSON.parse(readFileSync('artifacts/contracts/SottoRFQ.sol/SottoRFQ.json', 'utf8'));
const ABI = RFQ.abi;
const BYTECODE = RFQ.bytecode;
const ESCROW = JSON.parse(readFileSync('artifacts/contracts/SottoEscrow.sol/SottoEscrow.json', 'utf8'));
const ESCROW_ABI = ESCROW.abi;
const ERC20_ABI = [
  { type: 'function', name: 'mint', stateMutability: 'nonpayable', inputs: [{ name: 'to', type: 'address' }, { name: 'amount', type: 'uint256' }], outputs: [] },
  { type: 'function', name: 'balanceOf', stateMutability: 'view', inputs: [{ name: 'account', type: 'address' }], outputs: [{ name: '', type: 'uint256' }] },
];
const CONF_TOKEN_ABI = [
  { type: 'function', name: 'setOperator', stateMutability: 'nonpayable', inputs: [{ name: 'operator', type: 'address' }, { name: 'until', type: 'uint48' }], outputs: [] },
  { type: 'function', name: 'isOperator', stateMutability: 'view', inputs: [{ name: 'holder', type: 'address' }, { name: 'spender', type: 'address' }], outputs: [{ name: '', type: 'bool' }] },
  { type: 'function', name: 'confidentialBalanceOf', stateMutability: 'view', inputs: [{ name: 'account', type: 'address' }], outputs: [{ name: '', type: 'bytes32' }] },
];

const ADDRESS_FILE = '.sotto-address';
const WALLETS_FILE = '.sotto-wallets.json';
const DUST = parseEther('0.0006');
const DEADLINE_SECONDS = 80n;
const MAX_UINT48 = (1n << 48n) - 1n;

// 6-decimal token units. The contract is unit-agnostic; the UI scales.
const BUDGET = parseUnits('45000', 6);
const W_PRICE = 60n;
const W_SPEED = 40n;
const usd = (n) => parseUnits(String(n), 6);
const SELLERS = [
  { name: 'A', price: usd(42_000), days: 20n }, // 60*42000 + 40*20 = 2,520,800
  { name: 'B', price: usd(44_000), days: 5n },  // 60*44000 + 40*5  = 2,640,200
  { name: 'C', price: usd(40_000), days: 30n }, // 60*40000 + 40*30 = 2,401,200  ← winner
  { name: 'D', price: usd(46_000), days: 1n },  // over the 45,000 budget → ineligible
  { name: 'E', price: usd(41_000), days: 35n }, // 60*41000 + 40*35 = 2,461,400
  { name: 'F', price: usd(43_000), days: 10n }, // 60*43000 + 40*10 = 2,580,400
];
const EXPECTED_WINNER = 2;
const EXPECTED_WINNING_PRICE = usd(40_000);

const sellerArgIdx = process.argv.indexOf('--sellers');
const SELLER_COUNT = sellerArgIdx > -1 ? Number(process.argv[sellerArgIdx + 1]) : 3;
if (!Number.isInteger(SELLER_COUNT) || SELLER_COUNT < 3 || SELLER_COUNT > 6) {
  console.error('✖ --sellers must be 3..6 (MAX_BIDS = 6; the scenario expects sellers A, B, C)');
  process.exit(1);
}

const step = (n, msg) => console.log(`\n[${n}] ${msg}`);
const link = (kind, hash) => `  https://testnet.bscscan.com/${kind}/${hash}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const fmt = (units) => formatUnits(units, 6);

const chain = { ...bscFhe, network: RPC };
const publicClient = createPublicClient({ chain: bscTestnet, transport: http(RPC, { timeout: 30_000 }) });
const ownerAccount = privateKeyToAccount(PK);
const ownerWallet = createWalletClient({ account: ownerAccount, chain: bscTestnet, transport: http(RPC, { timeout: 30_000 }) });
const ownerSdk = new ZamaSDK(createConfig({ chains: [chain], publicClient, walletClient: ownerWallet, relayers: { [chain.id]: node() } }));

function makeSdk(account) {
  const wallet = createWalletClient({ account, chain: bscTestnet, transport: http(RPC, { timeout: 30_000 }) });
  const sdk = new ZamaSDK(createConfig({ chains: [chain], publicClient, walletClient: wallet, relayers: { [chain.id]: node() } }));
  return { account, wallet, sdk };
}

async function waitOk(hash) {
  const receipt = await publicClient.waitForTransactionReceipt({ hash, timeout: 180_000 });
  if (receipt.status !== 'success') throw new Error(`tx reverted: ${hash}`);
  return receipt;
}

async function send(wallet, address, functionName, args, abi = ABI) {
  const hash = await wallet.writeContract({ address, abi, functionName, args, account: wallet.account, chain: bscTestnet });
  const receipt = await waitOk(hash);
  console.log(`  ✓ ${functionName}  gasUsed=${receipt.gasUsed}  tx=${hash}`);
  console.log(link('tx', hash));
  return receipt;
}

async function getBlockSafe() {
  for (let attempt = 1; ; attempt++) {
    try {
      return await publicClient.getBlock();
    } catch (e) {
      if (attempt >= 6) throw e;
      console.log(`  (rpc hiccup: ${e.shortMessage ?? e.message}, retrying ${attempt}/5)`);
      await sleep(1500);
    }
  }
}

async function fund(to, value = DUST) {
  const hash = await ownerWallet.sendTransaction({ to, value, account: ownerAccount, chain: bscTestnet });
  await waitOk(hash);
}

async function userDecrypt(sdk, handle, contractAddress) {
  const clear = await sdk.decryption.decryptValues([{ encryptedValue: handle, contractAddress }]);
  return BigInt(clear[handle]);
}

const read = (address, abi, functionName, args = []) => publicClient.readContract({ address, abi, functionName, args });

try {
  const [ownerBal, block] = await Promise.all([
    publicClient.getBalance({ address: ownerAccount.address }),
    publicClient.getBlock(),
  ]);
  console.log(`• chain   BSC testnet (97)  ${RPC}`);
  console.log(`• owner   ${ownerAccount.address}  (${formatEther(ownerBal)} tBNB)`);
  if (ownerBal < parseEther('0.001')) throw new Error('owner needs at least ~0.001 tBNB for dust + gas');

  // ── 0. Deploy (or reuse) SottoRFQ(cUSDCMock) ─────────────────────────────
  const reuseIdx = process.argv.indexOf('--reuse');
  let address;
  if (reuseIdx > -1) {
    address = process.argv[reuseIdx + 1];
    console.log(`• contract (reused) ${address}`);
  } else {
    step('0', 'Deploying SottoRFQ(cUSDCMock): SottoRFQ embeds SottoEscrow in its creation code…');
    const hash = await ownerWallet.deployContract({ abi: ABI, bytecode: BYTECODE, args: [CUSDCMOCK], account: ownerAccount, chain: bscTestnet });
    const receipt = await waitOk(hash);
    address = receipt.contractAddress;
    writeFileSync(ADDRESS_FILE, address);
    console.log(`  deployed at ${address}  gasUsed=${receipt.gasUsed}`);
    console.log(link('address', address));
    console.log(link('tx', hash));
  }
  const [escrowAddress, tokenAddress] = await Promise.all([
    read(address, ABI, 'escrow'),
    read(address, ABI, 'token'),
  ]);
  if (tokenAddress.toLowerCase() !== CUSDCMOCK.toLowerCase()) throw new Error(`contract token ${tokenAddress} is not cUSDCMock`);
  console.log(`• escrow  ${escrowAddress}`);
  console.log(`• token   ${tokenAddress} (cUSDCMock)`);

  // ── 1. Wallets, dust, and parallel input encryption ──────────────────────
  step('1', `Preparing buyer + ${SELLER_COUNT} seller wallets…`);
  // Persist throwaway wallets (testnet only) so reruns reuse the same dust-funded accounts.
  const saved = existsSync(WALLETS_FILE) ? JSON.parse(readFileSync(WALLETS_FILE, 'utf8')) : undefined;
  const buyerKey = saved?.buyer ?? generatePrivateKey();
  const sellerKeys = SELLERS.map((_, i) => saved?.sellers?.[i] ?? generatePrivateKey());
  writeFileSync(WALLETS_FILE, JSON.stringify({ buyer: buyerKey, sellers: sellerKeys }, null, 2));
  const buyer = makeSdk(privateKeyToAccount(buyerKey));
  const sellers = SELLERS.slice(0, SELLER_COUNT).map((s, i) => ({ ...s, ...makeSdk(privateKeyToAccount(sellerKeys[i])) }));
  for (const w of [buyer, ...sellers]) {
    const bal = await publicClient.getBalance({ address: w.account.address });
    // A buyer pays shield + setOperator + createRfq (~1.3M gas); keep enough headroom for all of it.
    if (bal < parseEther('0.00045')) await fund(w.account.address);
  }
  console.log(`  buyer  ${buyer.account.address}`);
  for (const s of sellers) console.log(`  seller ${s.name} ${s.account.address}  (price ${fmt(s.price)}, ${s.days} days)`);

  const resumeIdx = process.argv.indexOf('--resume');
  const RESUME_ID = resumeIdx > -1 ? BigInt(process.argv[resumeIdx + 1]) : undefined;
  let id;
  let deadline;
  let buyerBalBefore;
  let winnerBalBefore = 0n;
  let created;
  let depositAfterCreate;
  let funded;
  let fundedEv;
  let afterFund;
  let depositAfterFund;
  let createReceipt;
  let attestReceipt;
  let closeReceipt;
  let revealReceipt;
  const wrapped = buyer.sdk.createWrappedToken(CUSDCMOCK);

  if (RESUME_ID === undefined) {
  // ── 2. Buyer acquires confidential funds and approves the escrow ─────────
  step('2', 'Buyer: USDCMock.mint → shield → cUSDCMock, and setOperator(escrow)…');
  // Simulate the balance check without tripping the SDK's pre-flight; balanceOf(user) user-decrypts via the relayer.
  let confBalBefore;
  try {
    confBalBefore = await wrapped.balanceOf(buyer.account.address);
  } catch {
    confBalBefore = 0n; // no ciphertext yet
  }
  console.log(`  confidential balance before = ${fmt(confBalBefore)} cUSDCMock`);
  if (confBalBefore < BUDGET) {
    const need = BUDGET - confBalBefore;
    await send(buyer.wallet, USDCMOCK, 'mint', [buyer.account.address, need], ERC20_ABI);
    console.log(`  minted ${fmt(need)} USDCMock to buyer`);
    const tShield = Date.now();
    const shielded = await wrapped.shield(need);
    if (shielded.receipt.status !== 'success') throw new Error(`shield reverted: ${shielded.txHash}`);
    console.log(`  ✓ shield ${fmt(need)} USDCMock → cUSDCMock  tx=${shielded.txHash}  (${Date.now() - tShield} ms)`);
    console.log(link('tx', shielded.txHash));
  }
  await send(buyer.wallet, CUSDCMOCK, 'setOperator', [escrowAddress, MAX_UINT48], CONF_TOKEN_ABI);
  const operatorOk = await read(CUSDCMOCK, CONF_TOKEN_ABI, 'isOperator', [buyer.account.address, escrowAddress]);
  if (!operatorOk) throw new Error('escrow is not an operator for the buyer');
  console.log('  ✓ escrow is an ERC-7984 operator for the buyer');
  buyerBalBefore = await wrapped.balanceOf(buyer.account.address);
  console.log(`  confidential balance before RFQ = ${fmt(buyerBalBefore)} cUSDCMock`);
  if (buyerBalBefore < BUDGET) throw new Error('buyer confidential balance is short of the budget');
  // Record the expected winner's balance before this auction (it may hold winnings from earlier RFQs).
  try {
    winnerBalBefore = await sellers[2].sdk.createToken(CUSDCMOCK).balanceOf(sellers[2].account.address);
  } catch {
    winnerBalBefore = 0n;
  }
  console.log(`  seller C balance before RFQ = ${fmt(winnerBalBefore)} cUSDCMock`);

  const tEnc = Date.now();
  const [buyerEnc, ...sellerEncs] = await Promise.all([
    buyer.sdk.encrypt({
      values: [
        { type: 'euint64', value: BUDGET },
        { type: 'euint64', value: W_PRICE },
        { type: 'euint64', value: W_SPEED },
      ],
      contractAddress: address,
      userAddress: buyer.account.address,
    }),
    ...sellers.map((s) =>
      s.sdk.encrypt({
        values: [
          { type: 'euint64', value: s.price },
          { type: 'euint64', value: s.days },
        ],
        contractAddress: address,
        userAddress: s.account.address,
      }),
    ),
  ]);
  console.log(`  ✓ encrypted 1 buyer input + ${sellers.length} seller bids in ${Date.now() - tEnc} ms (relayer + KMS)`);

  // ── 3. Buyer posts the funded RFQ ────────────────────────────────────────
  step('3', 'Buyer posts the RFQ: encrypted budget 45,000 cUSDCMock + weights 60/40 are pulled into escrow…');
  const nowBlock = await getBlockSafe();
  deadline = nowBlock.timestamp + DEADLINE_SECONDS;
  createReceipt = await send(buyer.wallet, address, 'createRfq', [...buyerEnc.encryptedValues, buyerEnc.inputProof, deadline]);
  id = (await read(address, ABI, 'rfqCount')) - 1n;
  console.log(`  rfq id = ${id}   deadline = ${new Date(Number(deadline) * 1000).toISOString()}`);

  created = await read(address, ABI, 'getRfq', [id]);
  depositAfterCreate = await read(escrowAddress, ESCROW_ABI, 'getDeposit', [id]);
  console.log(`  funding state = ${created.funding} (0 Pending)   escrow deposit state = ${depositAfterCreate[3]} (1 Pending)`);
  console.log(`  budget handle        = ${created.budgetHandle}`);
  console.log(`  escrow amount handle = ${depositAfterCreate[1]}  ${depositAfterCreate[1].toLowerCase() === created.budgetHandle.toLowerCase() ? '(same ciphertext)' : '(MISMATCH)'}`);
  console.log(`  funding bit handle   = ${created.fundingOkHandle}`);

  // ── 4. KMS attests the encrypted funding bit (permissionless relay) ──────
  step('4', 'Public-decrypting ONLY the funding bit (ebool), then anyone relays the KMS proof via attestFunding()…');
  const tFund = Date.now();
  const fundPub = await ownerSdk.decryption.decryptPublicValues([created.fundingOkHandle]);
  const rawFund = Object.values(fundPub.clearValues)[0];
  funded = rawFund === true || rawFund === 1n || rawFund === 1 || rawFund === '1' || rawFund === 'true';
  console.log(`  ✓ funding bit = ${String(rawFund)} → ${funded ? 'FUNDED' : 'UNFUNDED'}  (${Date.now() - tFund} ms)`);
  attestReceipt = await send(ownerWallet, address, 'attestFunding', [
    id,
    [created.fundingOkHandle],
    fundPub.abiEncodedClearValues,
    fundPub.decryptionProof,
  ]);
  fundedEv = parseEventLogs({ abi: ABI, logs: attestReceipt.logs, eventName: 'RfqFunded' })[0];
  afterFund = await read(address, ABI, 'getRfq', [id]);
  depositAfterFund = await read(escrowAddress, ESCROW_ABI, 'getDeposit', [id]);
  console.log(`  funding state = ${afterFund.funding} (1 Funded)   escrow deposit state = ${depositAfterFund[3]} (2 Funded)   RfqFunded event = ${fundedEv ? 'yes' : 'MISSING'}`);

  // ── 5. Sellers submit sealed bids ────────────────────────────────────────
  step('5', `Sellers submit ${sellers.length} encrypted bid(s)…`);
  for (let i = 0; i < sellers.length; i++) {
    const s = sellers[i];
    console.log(`  seller ${s.name}:`);
    await send(s.wallet, address, 'submitBid', [id, ...sellerEncs[i].encryptedValues, sellerEncs[i].inputProof]);
  }
  } else {
    // Resume after bids landed: close → reveal → settle → verify only.
    step('2-5', `Resuming RFQ #${RESUME_ID} (bids already submitted), skipping mint/shield/create/attest/bid…`);
    id = RESUME_ID;
    created = await read(address, ABI, 'getRfq', [id]);
    afterFund = created;
    deadline = created.deadline;
    depositAfterCreate = await read(escrowAddress, ESCROW_ABI, 'getDeposit', [id]);
    depositAfterFund = depositAfterCreate;
    funded = created.funding === 1;
    fundedEv = funded;
    // Pre-auction balances for a resumed run are passed explicitly (they are not recoverable from chain state).
    const argUnits = (flag, fallback) => {
      const i = process.argv.indexOf(flag);
      return i > -1 ? parseUnits(process.argv[i + 1], 6) : fallback;
    };
    buyerBalBefore = argUnits('--buyer-before', BUDGET);
    winnerBalBefore = argUnits('--winner-before', 0n);
    console.log(`  rfq #${id}: funding=${created.funding} bidCount=${created.bidCount} closed=${created.closed} deadline=${new Date(Number(deadline) * 1000).toISOString()}`);
    console.log(`  pre-auction balances (resume args): buyer ${fmt(buyerBalBefore)} · seller C ${fmt(winnerBalBefore)}`);
  }

  // ── 6. Wait for the deadline (public chain, no time travel) ─────────────
  step('6', 'Waiting for the deadline…');
  for (;;) {
    const b = await getBlockSafe();
    const left = Number(deadline) - Number(b.timestamp);
    if (left <= 0) break;
    process.stdout.write(`  ${left}s remaining…\r`);
    await sleep(Math.min(5000, left * 1000 + 200));
  }
  console.log('  ✓ deadline reached');

  // ── 7. close(): encrypted scoring + budget gate + argmin ─────────────────
  step('7', `close(): FHE scores all ${sellers.length} bids, enforces the budget gate, picks the winner…`);
  if (afterFund.closed) {
    console.log(`  rfq #${id} was already closed on-chain, skipping close()`);
  } else {
    closeReceipt = await send(ownerWallet, address, 'close', [id]);
  }
  const view = await read(address, ABI, 'getRfq', [id]);
  console.log(`  winnerIdxHandle = ${view.winnerIdxHandle}`);

  let after;
  let depositAfterSettle;
  let winnerIndex;
  let revealed;
  let paid;
  let refunded;
  let eventsChecked = false;

  if (view.revealed) {
    // Already settled in an earlier invocation: read the verdict from state + historical logs.
    step('8-9', `RFQ #${id} already revealed on-chain (winner=${view.winner}), skipping public-decrypt + finalizeReveal…`);
    after = view;
    depositAfterSettle = await read(escrowAddress, ESCROW_ABI, 'getDeposit', [id]);
    winnerIndex = Number(view.winnerIndex);
    // Pass --reveal-tx <hash> to verify the events emitted by the original settlement transaction.
    const revealTxIdx = process.argv.indexOf('--reveal-tx');
    if (revealTxIdx > -1) {
      const r = await publicClient.getTransactionReceipt({ hash: process.argv[revealTxIdx + 1] });
      revealed = parseEventLogs({ abi: ABI, logs: r.logs, eventName: 'RfqRevealed' }).find((e) => e.args.id === id);
      paid = parseEventLogs({ abi: ESCROW_ABI, logs: r.logs, eventName: 'WinnerPaid' }).find((e) => e.args.rfqId === id);
      refunded = parseEventLogs({ abi: ESCROW_ABI, logs: r.logs, eventName: 'BuyerRefunded' }).find((e) => e.args.rfqId === id);
      eventsChecked = true;
      console.log(`  settlement receipt ${r.transactionHash} (block ${r.blockNumber}): logs=${r.logs.length}`);
    } else {
      console.log('  (no --reveal-tx passed: event checks fall back to state only)');
    }
  } else {
  // ── 8. Public decryption of the winner index, then finalizeReveal + settle
  step('8', 'Public-decrypting ONLY the winner index (relayer → KMS signature)…');
  const tPub = Date.now();
  const pub = await ownerSdk.decryption.decryptPublicValues([view.winnerIdxHandle]);
  winnerIndex = Number(Object.values(pub.clearValues)[0]);
  console.log(`  ✓ winner index = ${winnerIndex}  (${Date.now() - tPub} ms)`);

  step('9', 'finalizeReveal(): KMS checkSignatures on-chain, escrow pays winner + refunds encrypted change to buyer…');
  revealReceipt = await send(ownerWallet, address, 'finalizeReveal', [
    id,
    [view.winnerIdxHandle],
    pub.abiEncodedClearValues,
    pub.decryptionProof,
  ]);
  after = await read(address, ABI, 'getRfq', [id]);
  depositAfterSettle = await read(escrowAddress, ESCROW_ABI, 'getDeposit', [id]);
  revealed = parseEventLogs({ abi: ABI, logs: revealReceipt.logs, eventName: 'RfqRevealed' })[0];
  paid = parseEventLogs({ abi: ESCROW_ABI, logs: revealReceipt.logs, eventName: 'WinnerPaid' })[0];
  refunded = parseEventLogs({ abi: ESCROW_ABI, logs: revealReceipt.logs, eventName: 'BuyerRefunded' })[0];
  eventsChecked = true;
  }
  console.log(`  winner      = ${after.winner}`);
  console.log(`  winnerIndex = ${after.winnerIndex}`);
  console.log(`  RfqRevealed = ${revealed ? `winner=${revealed.args.winner} index=${revealed.args.winnerIndex}` : 'MISSING'}`);
  console.log(`  WinnerPaid  = ${paid ? `winner=${paid.args.winner}` : 'MISSING'}   BuyerRefunded = ${refunded ? 'unexpected' : 'no (change refunded, not full refund)'}`);
  console.log(`  escrow deposit state = ${depositAfterSettle[3]} (4 Settled)`);

  // ── 10. Settlement + blindness checks, live on chain ─────────────────────
  step('10', 'Verifying encrypted settlement and blindness against the live ACL + relayer…');
  const winningHandle = await read(address, ABI, 'winnerPriceHandle', [id]);
  const losingHandle = (await read(address, ABI, 'getBid', [id, 0]))[1];

  const buyerBalAfter = await wrapped.balanceOf(buyer.account.address);
  const sellerCToken = sellers[2].sdk.createToken(CUSDCMOCK);
  const winnerBal = await sellerCToken.balanceOf(sellers[2].account.address);
  const wonDelta = winnerBal - winnerBalBefore;
  const sellerABalHandle = await read(CUSDCMOCK, CONF_TOKEN_ABI, 'confidentialBalanceOf', [sellers[0].account.address]);
  const expectedBuyer = buyerBalBefore - BUDGET + (BUDGET - EXPECTED_WINNING_PRICE); // − price (escrow kept the change)
  console.log(`  buyer  confidential balance after = ${fmt(buyerBalAfter)}  (expected ${fmt(expectedBuyer)})`);
  console.log(`  winner confidential balance       = ${fmt(winnerBal)}  (was ${fmt(winnerBalBefore)} → received ${fmt(wonDelta)}; expected ${fmt(EXPECTED_WINNING_PRICE)})`);
  console.log(`  losing seller A balance handle    = ${sellerABalHandle}  ${sellerABalHandle === zeroHash ? '(no ciphertext: never paid)' : ''}`);

  const acl = {
    'winning amount readable by buyer': await read(address, ABI, 'isPriceReadable', [id, EXPECTED_WINNER, buyer.account.address]),
    'winning amount readable by winning seller': await read(address, ABI, 'isPriceReadable', [id, EXPECTED_WINNER, sellers[2].account.address]),
    'winning amount readable by escrow': await read(address, ABI, 'isPriceReadable', [id, EXPECTED_WINNER, escrowAddress]),
    'winning amount readable by owner': await read(address, ABI, 'isPriceReadable', [id, EXPECTED_WINNER, ownerAccount.address]),
    'winning amount readable by losing seller A': await read(address, ABI, 'isPriceReadable', [id, EXPECTED_WINNER, sellers[0].account.address]),
    'losing bid (idx 0) readable by buyer': await read(address, ABI, 'isPriceReadable', [id, 0, buyer.account.address]),
    'losing bid (idx 0) readable by owner': await read(address, ABI, 'isPriceReadable', [id, 0, ownerAccount.address]),
    'budget readable by escrow': await read(address, ABI, 'isBudgetReadable', [id, escrowAddress]),
    'budget readable by owner': await read(address, ABI, 'isBudgetReadable', [id, ownerAccount.address]),
  };
  for (const [k, v] of Object.entries(acl)) console.log(`  ${v ? 'ALLOW' : 'DENY '}  ${k}`);

  // Only a real NOT_ENTITLED answer counts as a denial; a timeout or transport error is a failure.
  const denied = async (label, fn) => {
    try {
      const v = await fn();
      console.log(`  ✖ ${label}: UNEXPECTEDLY DECRYPTED ${v}`);
      return false;
    } catch (e) {
      const code = e.code ?? e.name ?? 'error';
      if (code !== 'NOT_ENTITLED') {
        console.log(`  ✖ ${label}: expected NOT_ENTITLED, got ${code}: ${(e.shortMessage ?? e.message ?? '').slice(0, 120)}`);
        return false;
      }
      console.log(`  ✓ denied: ${label}  (NOT_ENTITLED)`);
      return true;
    }
  };

  const buyerWinning = await userDecrypt(buyer.sdk, winningHandle, address);
  const winnerWinning = await userDecrypt(sellers[2].sdk, winningHandle, address);
  console.log(`  ✓ buyer decrypted the winning amount  = ${fmt(buyerWinning)}`);
  console.log(`  ✓ winner decrypted the winning amount = ${fmt(winnerWinning)}`);

  const denials = [
    await denied('owner decrypting the winning amount', () => userDecrypt(ownerSdk, winningHandle, address)),
    await denied('losing seller A decrypting the winning amount', () => userDecrypt(sellers[0].sdk, winningHandle, address)),
    await denied('buyer decrypting losing bid (idx 0)', () => userDecrypt(buyer.sdk, losingHandle, address)),
    await denied('owner decrypting losing bid (idx 0)', () => userDecrypt(ownerSdk, losingHandle, address)),
    await denied('winning seller C decrypting losing bid (idx 0)', () => userDecrypt(sellers[2].sdk, losingHandle, address)),
    await denied('owner decrypting the budget', () => userDecrypt(ownerSdk, after.budgetHandle, address)),
  ];

  // ── 11. Verdict ──────────────────────────────────────────────────────────
  step('11', 'Verdict');
  const checks = {
    // deposit state 2 = Funded, 4 = Settled (a resumed run may inspect an RFQ that already settled)
    'funding bit attested true + RfqFunded': funded && afterFund.funding === 1 && [2, 4].includes(Number(depositAfterFund[3])) && Boolean(fundedEv),
    'escrow held the same ciphertext the auction compared': depositAfterCreate[1].toLowerCase() === created.budgetHandle.toLowerCase(),
    'escrow deposit state = Settled (4)': depositAfterSettle[3] === 4,
    'winner index is 2 (seller C)': winnerIndex === EXPECTED_WINNER && after.winnerIndex === EXPECTED_WINNER,
    'winner address is seller C': after.winner.toLowerCase() === sellers[2].account.address.toLowerCase(),
    'RfqRevealed + escrow WinnerPaid emitted': eventsChecked
      ? Boolean(revealed) && Boolean(paid) && !refunded
      : after.revealed && after.winner.toLowerCase() === sellers[2].account.address.toLowerCase(),
    'buyer got encrypted change back': buyerBalAfter === expectedBuyer,
    'winner paid winning price': wonDelta === EXPECTED_WINNING_PRICE,
    'losing seller holds no ciphertext balance': sellerABalHandle === zeroHash,
    'buyer + winner read the winning amount': buyerWinning === EXPECTED_WINNING_PRICE && winnerWinning === EXPECTED_WINNING_PRICE,
    'ACL matches the claim':
      acl['winning amount readable by buyer'] &&
      acl['winning amount readable by winning seller'] &&
      acl['winning amount readable by escrow'] &&
      !acl['winning amount readable by owner'] &&
      !acl['winning amount readable by losing seller A'] &&
      !acl['losing bid (idx 0) readable by buyer'] &&
      !acl['losing bid (idx 0) readable by owner'] &&
      acl['budget readable by escrow'] &&
      !acl['budget readable by owner'],
    [`all ${denials.length} live decryption denials held`]: denials.every(Boolean),
  };
  for (const [k, v] of Object.entries(checks)) console.log(`  ${v ? '✔' : '✖'} ${k}`);
  if (!Object.values(checks).every(Boolean)) {
    console.error('\n✖ live auction checks failed');
    process.exit(1);
  }
  console.log(`\n✔ Sotto live funded auction (${sellers.length} bids) passed on BSC testnet. SottoRFQ ${address}, escrow ${escrowAddress}, rfq #${id}`);
  console.log(`  createRfq tx      ${createReceipt?.transactionHash ?? '(resumed)'}`);
  console.log(`  attestFunding tx  ${attestReceipt?.transactionHash ?? '(resumed)'}`);
  console.log(`  close tx          ${closeReceipt?.transactionHash ?? '(earlier run)'}`);
  console.log(`  finalizeReveal tx ${revealReceipt?.transactionHash ?? '(earlier run)'}`);
  process.exit(0);
} catch (error) {
  console.error('\n✖ Sotto live run failed:', error?.shortMessage ?? error?.message ?? error);
  if (error?.cause) console.error('  cause:', error.cause?.shortMessage ?? error.cause?.message ?? error.cause);
  process.exit(1);
}
