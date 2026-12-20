#!/usr/bin/env node
// SottoRFQ — live end-to-end auction on BSC testnet (chain 97) through the real relayer/KMS.
//
//   buyer   : throwaway wallet, posts RFQ with encrypted budget + weights
//   sellers : 3 throwaway wallets, each posts an encrypted (price, deliveryDays) bid
//   owner   : the deployer — closes after the deadline, public-decrypts the winner index,
//             finalizes the reveal, and is then DENIED access to every bid amount.
//
// Usage:
//   node scripts/sotto-testnet.mjs                 # deploy fresh SottoRFQ and run one auction
//   node scripts/sotto-testnet.mjs --reuse <addr>  # run against an existing deployment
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
  http,
  parseEther,
  parseEventLogs,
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

const ABI = JSON.parse(readFileSync('artifacts/contracts/SottoRFQ.sol/SottoRFQ.json', 'utf8')).abi;
const BYTECODE = JSON.parse(readFileSync('artifacts/contracts/SottoRFQ.sol/SottoRFQ.json', 'utf8')).bytecode;
const ADDRESS_FILE = '.sotto-address';
const WALLETS_FILE = '.sotto-wallets.json';
const DUST = parseEther('0.0006');
const DEADLINE_SECONDS = 80n;

// Whole-unit prices in this spike (the 6-decimal scaling is a UI concern; the contract is unit-agnostic).
const BUDGET = 45_000n;
const W_PRICE = 60n;
const W_SPEED = 40n;
const SELLERS = [
  { name: 'A', price: 42_000n, days: 20n }, // 60*42000 + 40*20 = 2,520,800
  { name: 'B', price: 44_000n, days: 5n }, //  60*44000 + 40*5  = 2,640,200
  { name: 'C', price: 40_000n, days: 30n }, // 60*40000 + 40*30 = 2,401,200  ← winner
];
const EXPECTED_WINNER = 2;
const EXPECTED_WINNING_PRICE = 40_000n;

const step = (n, msg) => console.log(`\n[${n}] ${msg}`);
const link = (kind, hash) => `  https://testnet.bscscan.com/${kind}/${hash}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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
  const receipt = await publicClient.waitForTransactionReceipt({ hash, timeout: 120_000 });
  if (receipt.status !== 'success') throw new Error(`tx reverted: ${hash}`);
  return receipt;
}

async function send(wallet, address, functionName, args) {
  const hash = await wallet.writeContract({ address, abi: ABI, functionName, args, account: wallet.account, chain: bscTestnet });
  const receipt = await waitOk(hash);
  console.log(`  ✓ ${functionName}  gasUsed=${receipt.gasUsed}  tx=${hash}`);
  console.log(link('tx', hash));
  return receipt;
}

async function fund(to) {
  const hash = await ownerWallet.sendTransaction({ to, value: DUST, account: ownerAccount, chain: bscTestnet });
  await waitOk(hash);
}

async function userDecrypt(sdk, handle, contractAddress, userAddress) {
  const clear = await sdk.decryption.decryptValues([{ encryptedValue: handle, contractAddress }]);
  return BigInt(clear[handle]);
}

try {
  const [ownerBal, block] = await Promise.all([
    publicClient.getBalance({ address: ownerAccount.address }),
    publicClient.getBlock(),
  ]);
  const now = block.timestamp;
  console.log(`• chain   BSC testnet (97)  ${RPC}`);
  console.log(`• owner   ${ownerAccount.address}  (${formatEther(ownerBal)} tBNB)`);
  if (ownerBal < parseEther('0.004')) throw new Error('owner needs at least ~0.004 tBNB to fund buyer + 3 sellers and pay gas');

  // ── 0. Deploy (or reuse) ─────────────────────────────────────────────────
  const reuseIdx = process.argv.indexOf('--reuse');
  let address;
  if (reuseIdx > -1) {
    address = process.argv[reuseIdx + 1];
  } else if (process.argv.includes('--deploy') || !existsSync(ADDRESS_FILE)) {
    step('0', 'Deploying SottoRFQ…');
    const hash = await ownerWallet.deployContract({ abi: ABI, bytecode: BYTECODE, args: [], account: ownerAccount, chain: bscTestnet });
    const receipt = await waitOk(hash);
    address = receipt.contractAddress;
    writeFileSync(ADDRESS_FILE, address);
    console.log(`  deployed at ${address}`);
    console.log(link('address', address));
  } else {
    address = readFileSync(ADDRESS_FILE, 'utf8').trim();
    console.log(`• contract (cached) ${address}`);
  }

  // ── 1. Wallets, dust, and parallel input encryption ──────────────────────
  step('1', 'Funding buyer + 3 seller wallets and encrypting all inputs in parallel…');
  // Persist the throwaway wallets so reruns reuse the same dust-funded accounts (testnet only).
  const saved = existsSync(WALLETS_FILE) ? JSON.parse(readFileSync(WALLETS_FILE, 'utf8')) : undefined;
  const buyerKey = saved?.buyer ?? generatePrivateKey();
  const sellerKeys = saved?.sellers ?? SELLERS.map(() => generatePrivateKey());
  writeFileSync(WALLETS_FILE, JSON.stringify({ buyer: buyerKey, sellers: sellerKeys }, null, 2));
  const buyer = makeSdk(privateKeyToAccount(buyerKey));
  const sellers = SELLERS.map((s, i) => ({ ...s, ...makeSdk(privateKeyToAccount(sellerKeys[i])) }));
  for (const w of [buyer, ...sellers]) {
    const bal = await publicClient.getBalance({ address: w.account.address });
    if (bal < parseEther('0.0002')) await fund(w.account.address);
  }
  console.log(`  buyer  ${buyer.account.address}`);
  for (const s of sellers) console.log(`  seller ${s.name} ${s.account.address}  (price ${s.price}, ${s.days} days)`);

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
  console.log(`  ✓ encrypted 1 buyer input + 3 seller bids in ${Date.now() - tEnc} ms (relayer + KMS)`);

  // ── 2. Buyer posts the RFQ ───────────────────────────────────────────────
  step('2', 'Buyer posts the RFQ (encrypted budget 45,000 · weights 60/40)…');
  const nowBlock = await publicClient.getBlock();
  const deadline = nowBlock.timestamp + DEADLINE_SECONDS;
  await send(buyer.wallet, address, 'createRfq', [...buyerEnc.encryptedValues, buyerEnc.inputProof, deadline]);
  const id = (await publicClient.readContract({ address, abi: ABI, functionName: 'rfqCount' })) - 1n;
  console.log(`  rfq id = ${id}   deadline = ${new Date(Number(deadline) * 1000).toISOString()}`);

  // ── 3. Sellers submit sealed bids ────────────────────────────────────────
  step('3', 'Sellers submit encrypted bids…');
  for (let i = 0; i < sellers.length; i++) {
    const s = sellers[i];
    console.log(`  seller ${s.name}:`);
    await send(s.wallet, address, 'submitBid', [id, ...sellerEncs[i].encryptedValues, sellerEncs[i].inputProof]);
  }

  // ── 4. Wait for the deadline (public chain — no time travel) ─────────────
  step('4', 'Waiting for the deadline…');
  for (;;) {
    const b = await publicClient.getBlock();
    const left = Number(deadline) - Number(b.timestamp);
    if (left <= 0) break;
    process.stdout.write(`  ${left}s remaining…\r`);
    await sleep(Math.min(5000, left * 1000 + 200));
  }
  console.log('  ✓ deadline reached');

  // ── 5. close(): encrypted scoring + argmin ───────────────────────────────
  step('5', 'close() — FHE scores all 3 bids, enforces the budget gate, picks the winner…');
  const closeReceipt = await send(ownerWallet, address, 'close', [id]);
  const view = await publicClient.readContract({ address, abi: ABI, functionName: 'getRfq', args: [id] });
  console.log(`  winnerIdxHandle = ${view.winnerIdxHandle}`);

  // ── 6. Public decryption of the winner index, then finalizeReveal ────────
  step('6', 'Public-decrypting ONLY the winner index (relayer → KMS signature)…');
  const tPub = Date.now();
  const pub = await ownerSdk.decryption.decryptPublicValues([view.winnerIdxHandle]);
  const winnerIndex = Number(Object.values(pub.clearValues)[0]);
  console.log(`  ✓ winner index = ${winnerIndex}  (${Date.now() - tPub} ms)`);

  step('7', 'finalizeReveal() — KMS checkSignatures on-chain, store winner, grant the winning amount to buyer + winner only…');
  const revealReceipt = await send(ownerWallet, address, 'finalizeReveal', [
    id,
    [view.winnerIdxHandle],
    pub.abiEncodedClearValues,
    pub.decryptionProof,
  ]);
  const after = await publicClient.readContract({ address, abi: ABI, functionName: 'getRfq', args: [id] });
  const revealed = parseEventLogs({ abi: ABI, logs: revealReceipt.logs, eventName: 'RfqRevealed' })[0];
  const revealedArgs = revealed?.args;
  console.log(`  winner      = ${after.winner}`);
  console.log(`  winnerIndex = ${after.winnerIndex}`);
  console.log(`  event       = ${revealedArgs ? `RfqRevealed(winner=${revealedArgs.winner}, index=${revealedArgs.winnerIndex})` : 'MISSING'}`);

  // ── 8. Blindness checks, on live chain ───────────────────────────────────
  step('8', 'Blindness checks against the live ACL and relayer…');
  const winningHandle = await publicClient.readContract({ address, abi: ABI, functionName: 'winnerPriceHandle', args: [id] });
  const losingHandle = (await publicClient.readContract({ address, abi: ABI, functionName: 'getBid', args: [id, 0] }))[1];

  const acl = {
    'winning amount readable by buyer': await publicClient.readContract({ address, abi: ABI, functionName: 'isPriceReadable', args: [id, 2, buyer.account.address] }),
    'winning amount readable by winning seller': await publicClient.readContract({ address, abi: ABI, functionName: 'isPriceReadable', args: [id, 2, sellers[2].account.address] }),
    'winning amount readable by owner': await publicClient.readContract({ address, abi: ABI, functionName: 'isPriceReadable', args: [id, 2, ownerAccount.address] }),
    'winning amount readable by losing seller A': await publicClient.readContract({ address, abi: ABI, functionName: 'isPriceReadable', args: [id, 2, sellers[0].account.address] }),
    'losing bid (idx 0) readable by buyer': await publicClient.readContract({ address, abi: ABI, functionName: 'isPriceReadable', args: [id, 0, buyer.account.address] }),
    'losing bid (idx 0) readable by owner': await publicClient.readContract({ address, abi: ABI, functionName: 'isPriceReadable', args: [id, 0, ownerAccount.address] }),
  };
  for (const [k, v] of Object.entries(acl)) console.log(`  ${v ? 'ALLOW' : 'DENY '}  ${k}`);

  const denied = async (label, fn) => {
    try {
      const v = await fn();
      console.log(`  ✖ ${label}: UNEXPECTEDLY DECRYPTED ${v}`);
      return false;
    } catch (e) {
      console.log(`  ✓ denied: ${label}  (${e.code ?? e.name ?? 'error'})`);
      return true;
    }
  };

  const buyerWinning = await userDecrypt(buyer.sdk, winningHandle, address, buyer.account.address);
  const winnerWinning = await userDecrypt(sellers[2].sdk, winningHandle, address, sellers[2].account.address);
  console.log(`  ✓ buyer decrypted the winning amount  = ${buyerWinning}`);
  console.log(`  ✓ winner decrypted the winning amount = ${winnerWinning}`);

  const denials = [
    await denied('owner decrypting the winning amount', () => userDecrypt(ownerSdk, winningHandle, address, ownerAccount.address)),
    await denied('losing seller A decrypting the winning amount', () => userDecrypt(sellers[0].sdk, winningHandle, address, sellers[0].account.address)),
    await denied('buyer decrypting losing bid (idx 0)', () => userDecrypt(buyer.sdk, losingHandle, address, buyer.account.address)),
    await denied('owner decrypting losing bid (idx 0)', () => userDecrypt(ownerSdk, losingHandle, address, ownerAccount.address)),
    await denied('winning seller C decrypting losing bid (idx 0)', () => userDecrypt(sellers[2].sdk, losingHandle, address, sellers[2].account.address)),
  ];

  // ── 9. Verdict ───────────────────────────────────────────────────────────
  step('9', 'Verdict');
  const checks = {
    'winner index is 2 (seller C)': winnerIndex === EXPECTED_WINNER && after.winnerIndex === EXPECTED_WINNER,
    'winner address is seller C': after.winner.toLowerCase() === sellers[2].account.address.toLowerCase(),
    'RfqRevealed emitted': Boolean(revealed),
    'buyer reads winning amount': buyerWinning === EXPECTED_WINNING_PRICE,
    'winner reads winning amount': winnerWinning === EXPECTED_WINNING_PRICE,
    'ACL matches the claim': acl['winning amount readable by buyer'] && acl['winning amount readable by winning seller'] && !acl['winning amount readable by owner'] && !acl['winning amount readable by losing seller A'] && !acl['losing bid (idx 0) readable by buyer'] && !acl['losing bid (idx 0) readable by owner'],
    'all 5 live decryption denials held': denials.every(Boolean),
  };
  for (const [k, v] of Object.entries(checks)) console.log(`  ${v ? '✔' : '✖'} ${k}`);
  if (!Object.values(checks).every(Boolean)) {
    console.error('\n✖ live auction checks failed');
    process.exit(1);
  }
  console.log(`\n✔ SottoRFQ live auction passed on BSC testnet — contract ${address}, rfq #${id}`);
  console.log(`  close tx   ${closeReceipt.transactionHash}`);
  process.exit(0);
} catch (error) {
  console.error('\n✖ Sotto live run failed:', error?.shortMessage ?? error?.message ?? error);
  if (error?.cause) console.error('  cause:', error.cause?.shortMessage ?? error.cause?.message ?? error.cause);
  process.exit(1);
}
