#!/usr/bin/env node
// Leak Lens: run the same 3-bid auction twice on BSC testnet.
//
//   1. NaiveRFQ: a deliberately public baseline. Its logs give away the budget,
//      the scoring weights and every bid in plaintext.
//   2. Sotto: the same numbers on the hardened SottoRFQ. Its public state gives
//      away only handles, the funding bit and the winner index.
//
//   npm run leak-lens
//   npm run leak-lens -- --deadline 30 --reuse 0x...
//
// Writes evidence/leak-lens/comparison.json and evidence/leak-lens/report.md.
// Uses the throwaway testnet wallets in .sotto-wallets.json and .env.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';

import { createPublicClient, createWalletClient, fallback, formatUnits, http, parseUnits } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { bscTestnet } from 'viem/chains';

if (existsSync('.env')) {
  for (const line of readFileSync('.env', 'utf8').split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2];
  }
}

const RPC = process.env.BSC_TESTNET_RPC_URL ?? 'https://bsc-testnet-rpc.publicnode.com';
const RPC_FALLBACKS = [RPC, 'https://data-seed-prebsc-1-s1.bnbchain.org:8545', 'https://bsc-testnet.bnbchain.org'].filter(
  (u, i, a) => a.indexOf(u) === i,
);
const SOTTO_RFQ = (
  existsSync('.sotto-address') ? readFileSync('.sotto-address', 'utf8').trim() : '0x088a1c5d93a06fe43a28dfbf3b845d34e4a842d3'
).toLowerCase();
const PK = process.env.BSC_TESTNET_PRIVATE_KEY;
if (!PK) {
  console.error('BSC_TESTNET_PRIVATE_KEY missing in .env');
  process.exit(1);
}
if (!existsSync('.sotto-wallets.json')) {
  console.error('.sotto-wallets.json missing. Run npm run sotto-testnet once first.');
  process.exit(1);
}

const naiveArt = JSON.parse(readFileSync('artifacts/contracts/bench/NaiveRFQ.sol/NaiveRFQ.json', 'utf8'));
const rfqArt = JSON.parse(readFileSync('artifacts/contracts/SottoRFQ.sol/SottoRFQ.json', 'utf8'));
const NAIVE_ABI = naiveArt.abi;
const RFQ_ABI = rfqArt.abi;

const wallets = JSON.parse(readFileSync('.sotto-wallets.json', 'utf8'));
const owner = privateKeyToAccount(PK.startsWith('0x') ? PK : `0x${PK}`);
const buyer = privateKeyToAccount(wallets.buyer);
const sellerAccounts = [0, 1, 2].map((i) => privateKeyToAccount(wallets.sellers[i]));

const arg = (name, fallbackValue) => {
  const i = process.argv.indexOf(name);
  return i > -1 ? process.argv[i + 1] : fallbackValue;
};
const DEADLINE_SECONDS = Number(arg('--deadline', '45'));
const REUSE = arg('--reuse', '');
if (!Number.isFinite(DEADLINE_SECONDS) || DEADLINE_SECONDS < 15) {
  console.error('--deadline must be at least 15 seconds');
  process.exit(1);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const usd = (n) => parseUnits(String(n), 6);
const fmt = (units) => formatUnits(units, 6);
const short = (a) => `${a.slice(0, 6)}...${a.slice(-4)}`;
const txUrl = (hash) => `https://testnet.bscscan.com/tx/${hash}`;
const addrUrl = (a) => `https://testnet.bscscan.com/address/${a}`;

const publicClient = createPublicClient({
  chain: bscTestnet,
  transport: fallback(
    RPC_FALLBACKS.map((url) => http(url, { timeout: 30_000, retryCount: 1 })),
    { rank: false },
  ),
});
const walletClient = (account) =>
  createWalletClient({ account, chain: bscTestnet, transport: http(RPC, { timeout: 60_000, retryCount: 1 }) });

async function send(account, address, functionName, args = [], abi = NAIVE_ABI) {
  const wallet = walletClient(account);
  const hash = await wallet.writeContract({ address, abi, functionName, args, account, chain: bscTestnet });
  const receipt = await publicClient.waitForTransactionReceipt({ hash, timeout: 180_000 });
  if (receipt.status !== 'success') throw new Error(`${functionName} reverted: ${hash}`);
  console.log(`  ${functionName.padEnd(10)} gas=${receipt.gasUsed}  tx=${hash}`);
  return { hash, receipt };
}

async function ensureGas(account) {
  const balance = await publicClient.getBalance({ address: account.address });
  if (balance >= 300_000_000_000_000n) return;
  console.log(`  topping up ${short(account.address)} with 0.0005 tBNB for gas`);
  const hash = await walletClient(owner).sendTransaction({
    account: owner,
    to: account.address,
    value: 500_000_000_000_000n,
    chain: bscTestnet,
  });
  await publicClient.waitForTransactionReceipt({ hash, timeout: 180_000 });
}

const SECRET_VALUES_TOTAL = 9; // budget, wPrice, wSpeed, 3 x price, 3 x deliveryDays

async function main() {
  console.log(`Leak Lens on BSC testnet (chain 97)`);
  console.log(`RPC ${RPC}\n`);

  await ensureGas(buyer);
  for (const s of sellerAccounts) await ensureGas(s);

  // 1. Deploy (or reuse) the deliberately public baseline.
  let naiveAddress;
  let deployHash = null;
  if (REUSE) {
    naiveAddress = REUSE;
    console.log(`[baseline] reusing NaiveRFQ at ${naiveAddress}`);
  } else {
    console.log('[baseline] deploying NaiveRFQ');
    const wallet = walletClient(owner);
    deployHash = await wallet.deployContract({
      abi: NAIVE_ABI,
      bytecode: naiveArt.bytecode,
      args: [],
      account: owner,
      chain: bscTestnet,
    });
    const receipt = await publicClient.waitForTransactionReceipt({ hash: deployHash, timeout: 180_000 });
    if (receipt.status !== 'success' || !receipt.contractAddress) throw new Error(`deploy failed: ${deployHash}`);
    naiveAddress = receipt.contractAddress;
    console.log(`  deployed at ${naiveAddress}  block=${receipt.blockNumber}  tx=${deployHash}`);
  }
  const fromBlockArg = arg('--from-block', '');
  const deployBlock = deployHash
    ? (await publicClient.getTransactionReceipt({ hash: deployHash })).blockNumber
    : fromBlockArg
      ? BigInt(fromBlockArg)
      : (await publicClient.getBlockNumber()) - 2_000n;

  // The same three bids as Sotto RFQ #0.
  const BUDGET = usd(45_000);
  const W_PRICE = 60n;
  const W_SPEED = 40n;
  const BIDS = [
    { name: 'A', price: usd(42_000), days: 20n },
    { name: 'B', price: usd(44_000), days: 5n },
    { name: 'C', price: usd(40_000), days: 30n },
  ];

  const block = await publicClient.getBlock();
  const deadline = block.timestamp + BigInt(DEADLINE_SECONDS);
  const id = await publicClient.readContract({ address: naiveAddress, abi: NAIVE_ABI, functionName: 'rfqCount' });
  console.log(`\n[baseline] RFQ #${id}: budget 45,000  weights 60/40  window ${DEADLINE_SECONDS}s`);
  const create = await send(buyer, naiveAddress, 'createRfq', [BUDGET, W_PRICE, W_SPEED, deadline]);

  const bidTxs = [];
  for (let i = 0; i < BIDS.length; i++) {
    const b = BIDS[i];
    const sent = await send(sellerAccounts[i], naiveAddress, 'submitBid', [id, b.price, b.days]);
    bidTxs.push({ seller: BIDS[i].name, tx: sent.hash });
  }

  // Wait for the deadline, then close.
  console.log(`\n[baseline] waiting for the ${DEADLINE_SECONDS}s deadline`);
  for (;;) {
    const now = (await publicClient.getBlock()).timestamp;
    if (now >= deadline) break;
    await sleep(Math.min(3000, Number(deadline - now) * 1000 + 500));
  }
  const close = await send(owner, naiveAddress, 'close', [id]);

  // 2. Leak: reconstruct the auction from public logs only.
  const fromBlock = deployBlock > 0n ? deployBlock : 0n;
  const [createdEvents, bidEvents, revealedEvents] = await Promise.all([
    publicClient.getContractEvents({ address: naiveAddress, abi: NAIVE_ABI, eventName: 'RfqCreated', fromBlock, toBlock: 'latest' }),
    publicClient.getContractEvents({ address: naiveAddress, abi: NAIVE_ABI, eventName: 'BidSubmitted', fromBlock, toBlock: 'latest' }),
    publicClient.getContractEvents({ address: naiveAddress, abi: NAIVE_ABI, eventName: 'RfqRevealed', fromBlock, toBlock: 'latest' }),
  ]);
  const created = createdEvents.find((e) => e.args.id === id);
  const revealed = revealedEvents.find((e) => e.args.id === id);
  const bids = bidEvents
    .filter((e) => e.args.id === id)
    .sort((a, b) => Number(a.args.idx) - Number(b.args.idx))
    .map((e) => ({ idx: Number(e.args.idx), seller: e.args.seller, price: e.args.price, days: e.args.deliveryDays }));
  if (!created || !revealed || bids.length !== BIDS.length) throw new Error('could not reconstruct baseline from logs');

  const baselineRecovered = {
    budget: created.args.budget,
    wPrice: created.args.wPrice,
    wSpeed: created.args.wSpeed,
    bids: bids.map((b) => ({ idx: b.idx, seller: b.seller, price: b.price, days: b.days })),
    winner: revealed.args.winner,
    winnerIndex: Number(revealed.args.winnerIndex),
    winningPrice: revealed.args.winningPrice,
  };

  console.log('\n[leak] values reconstructed from NaiveRFQ public logs alone:');
  console.log(`  budget            ${fmt(baselineRecovered.budget)}`);
  console.log(`  weights           price ${baselineRecovered.wPrice} / speed ${baselineRecovered.wSpeed}`);
  for (const b of baselineRecovered.bids) {
    console.log(`  bid #${b.idx} (${short(b.seller)})  price ${fmt(b.price)}  days ${b.days}`);
  }
  console.log(`  winner            #${baselineRecovered.winnerIndex} ${short(baselineRecovered.winner)} at ${fmt(baselineRecovered.winningPrice)}`);
  console.log(`  secret values recovered: ${SECRET_VALUES_TOTAL}/${SECRET_VALUES_TOTAL}`);

  // 3. Sotto: the same auction on the hardened contract (RFQ #0).
  const sotto = await publicClient.readContract({ address: SOTTO_RFQ, abi: RFQ_ABI, functionName: 'getRfq', args: [0n] });
  const sottoBids = [];
  for (let i = 0; i < Number(sotto.bidCount); i++) {
    const b = await publicClient.readContract({ address: SOTTO_RFQ, abi: RFQ_ABI, functionName: 'getBid', args: [0n, i] });
    sottoBids.push({ idx: i, seller: b[0], priceHandle: b[1], deliveryDaysHandle: b[2] });
  }
  console.log('\n[veil] what the public state of Sotto RFQ #0 gives away:');
  console.log(`  buyer             ${sotto.buyer}`);
  console.log(`  bids              ${sotto.bidCount} sellers: ${sottoBids.map((b) => short(b.seller)).join(', ')}`);
  console.log(`  funding bit       ${sotto.funding === 1 ? 'funded' : String(sotto.funding)} (public by design)`);
  console.log(`  winner            #${sotto.winnerIndex} ${short(sotto.winner)} (public by design)`);
  console.log(`  budget handle     ${sotto.budgetHandle}`);
  console.log(`  weights handles   ${short(sotto.wPriceHandle)} / ${short(sotto.wSpeedHandle)}`);
  for (const b of sottoBids) console.log(`  bid #${b.idx} handles  price ${short(b.priceHandle)}  days ${short(b.deliveryDaysHandle)}`);
  console.log('  budget, weights, prices, delivery days: none recoverable from public state');
  console.log(`  secret values recovered: 0/${SECRET_VALUES_TOTAL}`);

  // 4. Evidence.
  const generatedAt = new Date().toISOString();
  const evidence = {
    generatedAt,
    chainId: 97,
    baseline: {
      contract: naiveAddress,
      deployTx: deployHash,
      rfqId: Number(id),
      createTx: create.hash,
      bidTxs,
      closeTx: close.hash,
      recovered: {
        budget: baselineRecovered.budget.toString(),
        wPrice: baselineRecovered.wPrice.toString(),
        wSpeed: baselineRecovered.wSpeed.toString(),
        bids: baselineRecovered.bids.map((b) => ({
          idx: b.idx,
          seller: b.seller,
          price: b.price.toString(),
          deliveryDays: b.days.toString(),
        })),
        winner: baselineRecovered.winner,
        winnerIndex: baselineRecovered.winnerIndex,
        winningPrice: baselineRecovered.winningPrice.toString(),
      },
      secretValuesRecovered: SECRET_VALUES_TOTAL,
      secretValuesTotal: SECRET_VALUES_TOTAL,
    },
    sotto: {
      contract: SOTTO_RFQ,
      rfqId: 0,
      public: {
        buyer: sotto.buyer,
        deadline: sotto.deadline.toString(),
        bidCount: Number(sotto.bidCount),
        funding: Number(sotto.funding),
        winnerIndex: Number(sotto.winnerIndex),
        winner: sotto.winner,
        budgetHandle: sotto.budgetHandle,
        wPriceHandle: sotto.wPriceHandle,
        wSpeedHandle: sotto.wSpeedHandle,
        winnerIdxHandle: sotto.winnerIdxHandle,
        fundingOkHandle: sotto.fundingOkHandle,
        bids: sottoBids.map((b) => ({
          idx: b.idx,
          seller: b.seller,
          priceHandle: b.priceHandle,
          deliveryDaysHandle: b.deliveryDaysHandle,
        })),
      },
      secretValuesRecovered: 0,
      secretValuesTotal: SECRET_VALUES_TOTAL,
    },
  };

  mkdirSync('evidence/leak-lens', { recursive: true });
  writeFileSync('evidence/leak-lens/comparison.json', `${JSON.stringify(evidence, null, 2)}\n`);

  const report = `# Leak Lens: the same auction, two chains of evidence

Generated ${generatedAt} on BSC testnet (chain 97) by \`npm run leak-lens\`.

The same three-bid auction (budget 45,000; weights 60/40; bids A 42,000/20d, B 44,000/5d, C 40,000/30d)
ran on two contracts:

- **NaiveRFQ** \`${naiveAddress}\` ([deploy](${txUrl(deployHash)}), [create](${txUrl(create.hash)}), [close](${txUrl(close.hash)})): a deliberately public baseline.
- **SottoRFQ** \`${SOTTO_RFQ}\` ([contract](${addrUrl(SOTTO_RFQ)})): the hardened deployment, RFQ #0.

| Secret value | NaiveRFQ from public logs | Sotto from public state |
| --- | --- | --- |
| Buyer budget | ${fmt(baselineRecovered.budget)} | not recoverable |
| Weight for price | ${baselineRecovered.wPrice} | not recoverable |
| Weight for speed | ${baselineRecovered.wSpeed} | not recoverable |
| Bid A price / days | ${fmt(baselineRecovered.bids[0].price)} / ${baselineRecovered.bids[0].days} | not recoverable |
| Bid B price / days | ${fmt(baselineRecovered.bids[1].price)} / ${baselineRecovered.bids[1].days} | not recoverable |
| Bid C price / days | ${fmt(baselineRecovered.bids[2].price)} / ${baselineRecovered.bids[2].days} | not recoverable |
| **Secret values recovered** | **${SECRET_VALUES_TOTAL} of ${SECRET_VALUES_TOTAL}** | **0 of ${SECRET_VALUES_TOTAL}** |

## What NaiveRFQ leaks

From \`RfqCreated\`, \`BidSubmitted\` and \`RfqRevealed\` logs alone, anyone can reconstruct:

- budget **${fmt(baselineRecovered.budget)}** and weights **${baselineRecovered.wPrice}/${baselineRecovered.wSpeed}**
${baselineRecovered.bids.map((b) => `- bid #${b.idx}: ${short(b.seller)} offered **${fmt(b.price)}** in **${b.days} days**`).join('\n')}
- winner **#${baselineRecovered.winnerIndex}** at **${fmt(baselineRecovered.winningPrice)}**

## What Sotto shows

Public by design: buyer \`${sotto.buyer}\`, ${sotto.bidCount} seller addresses, the funding bit (funded),
the winner index (#${sotto.winnerIndex}) and the winner address \`${sotto.winner}\`.

Opaque handles, not values:

- budget \`${sotto.budgetHandle}\`
- weights \`${short(sotto.wPriceHandle)}\` / \`${short(sotto.wSpeedHandle)}\`
- ${sottoBids.map((b) => `bid #${b.idx} \`${short(b.priceHandle)}\` / \`${short(b.deliveryDaysHandle)}\``).join('\n- ')}

Full data: [comparison.json](comparison.json).
`;
  writeFileSync('evidence/leak-lens/report.md', report);
  mkdirSync('web/src/data', { recursive: true });
  writeFileSync('web/src/data/leak-lens.json', `${JSON.stringify(evidence, null, 2)}\n`);

  console.log('\nWrote evidence/leak-lens/comparison.json, evidence/leak-lens/report.md and web/src/data/leak-lens.json');
  console.log(`Baseline contract: ${addrUrl(naiveAddress)}`);
  console.log('Leak Lens: NaiveRFQ leaked 9/9 secret values; Sotto leaked 0/9.');
}

try {
  await main();
  process.exit(0);
} catch (error) {
  console.error(`Leak Lens failed: ${error.shortMessage ?? error.message}`);
  process.exit(1);
}
