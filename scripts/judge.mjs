#!/usr/bin/env node
// Sotto judge check: verify the live deployment on BSC testnet with no wallet.
//
//   npm run judge
//
// Reads the chain through public RPCs only. Checks the contract pair, the three
// settled RFQs, the on-chain ACL truth table (owner blind, buyer and winner
// limited, losing sellers limited, stranger blind), and the artifact sizes.
// Exits 0 only if every check passes.

import { existsSync, readFileSync } from 'node:fs';

import { createPublicClient, fallback, http, isAddress, zeroAddress } from 'viem';
import { bscTestnet } from 'viem/chains';

if (existsSync('.env')) {
  for (const line of readFileSync('.env', 'utf8').split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2];
  }
}

const RPC_CANDIDATES = [
  process.env.BSC_TESTNET_RPC_URL,
  'https://bsc-testnet-rpc.publicnode.com',
  'https://data-seed-prebsc-1-s1.bnbchain.org:8545',
  'https://bsc-testnet.bnbchain.org',
].filter((u, i, a) => Boolean(u) && a.indexOf(u) === i);

const SOTTO_RFQ = (
  existsSync('.sotto-address') ? readFileSync('.sotto-address', 'utf8').trim() : '0x088a1c5d93a06fe43a28dfbf3b845d34e4a842d3'
).toLowerCase();
const CUSDCMOCK = '0xbD875FBC6048461f703691793049Da082CeF9e78';
const STRANGER = '0x000000000000000000000000000000000000dEaD';
const EIP170_LIMIT = 24576;

function readArtifact(path) {
  if (!existsSync(path)) {
    console.error(`Missing ${path}. Run: npm run compile`);
    process.exit(2);
  }
  return JSON.parse(readFileSync(path, 'utf8'));
}

const RFQ_ART = readArtifact('artifacts/contracts/SottoRFQ.sol/SottoRFQ.json');
const ESCROW_ART = readArtifact('artifacts/contracts/SottoEscrow.sol/SottoEscrow.json');
const ABI = RFQ_ART.abi;
const ESCROW_ABI = ESCROW_ART.abi;

const client = createPublicClient({
  chain: bscTestnet,
  transport: fallback(
    RPC_CANDIDATES.map((url) => http(url, { timeout: 20_000, retryCount: 1 })),
    { rank: false },
  ),
});

const results = [];
function check(name, pass, detail = '') {
  results.push({ name, pass: Boolean(pass), detail });
  const mark = pass ? '[ok]  ' : '[FAIL]';
  console.log(`${mark} ${name}${detail ? `  ${detail}` : ''}`);
}

async function read(address, abi, functionName, args = []) {
  return client.readContract({ address, abi, functionName, args });
}

const bytes = (hex) => (hex.length - 2) / 2;
const short = (a) => `${a.slice(0, 6)}...${a.slice(-4)}`;
const fmt = (n) => n.toLocaleString('en-US');

async function main() {
  console.log(`Sotto judge check`);
  console.log(`RFQ ${SOTTO_RFQ}`);
  console.log(`RPC candidates: ${RPC_CANDIDATES.join(', ')}\n`);

  const chainId = await client.getChainId();
  check('chain id is BSC testnet (97)', chainId === 97, `got ${chainId}`);

  const rfqCode = await client.getCode({ address: SOTTO_RFQ });
  check('SottoRFQ has code', Boolean(rfqCode && rfqCode !== '0x'), short(SOTTO_RFQ));
  if (!rfqCode || rfqCode === '0x') return;

  const [owner, token, escrow, count] = await Promise.all([
    read(SOTTO_RFQ, ABI, 'owner'),
    read(SOTTO_RFQ, ABI, 'token'),
    read(SOTTO_RFQ, ABI, 'escrow'),
    read(SOTTO_RFQ, ABI, 'rfqCount'),
  ]);
  const escrowCode = await client.getCode({ address: escrow });
  check('SottoEscrow has code', Boolean(escrowCode && escrowCode !== '0x'), short(escrow));
  check('SottoEscrow belongs to this RFQ', (await read(escrow, ESCROW_ABI, 'rfq')).toLowerCase() === SOTTO_RFQ);
  check('escrow and RFQ share the same token', (await read(escrow, ESCROW_ABI, 'token')).toLowerCase() === token.toLowerCase());
  check('settlement token is cUSDCMock', token.toLowerCase() === CUSDCMOCK.toLowerCase(), short(token));

  const rfqRuntime = bytes(RFQ_ART.deployedBytecode);
  const escrowRuntime = bytes(ESCROW_ART.deployedBytecode);
  check('SottoRFQ artifact under EIP-170', rfqRuntime <= EIP170_LIMIT, `${fmt(rfqRuntime)} B`);
  check('SottoEscrow artifact under EIP-170', escrowRuntime <= EIP170_LIMIT, `${fmt(escrowRuntime)} B`);

  check('at least three RFQs exist', count >= 3n, `rfqCount ${count}`);

  const expected = [
    { id: 0, bids: 3, winnerIndex: 2 },
    { id: 1, bids: 6, winnerIndex: 2 },
    { id: 2, bids: 3, winnerIndex: 2 },
  ];

  const rfqs = new Map();
  for (const e of expected) {
    if (count <= BigInt(e.id)) {
      check(`RFQ #${e.id} exists`, false, 'missing');
      continue;
    }
    const [r, d] = await Promise.all([
      read(SOTTO_RFQ, ABI, 'getRfq', [BigInt(e.id)]),
      read(escrow, ESCROW_ABI, 'getDeposit', [BigInt(e.id)]),
    ]);
    rfqs.set(e.id, r);
    const [depBuyer, depAmountHandle, depFundingHandle, depState] = d;
    const tag = `RFQ #${e.id}`;
    check(`${tag} funded, closed, revealed`, r.funding === 1 && r.closed && r.revealed, `bids ${r.bidCount}`);
    check(`${tag} bid count is ${e.bids}`, Number(r.bidCount) === e.bids);
    check(`${tag} winner index is ${e.winnerIndex}`, Number(r.winnerIndex) === e.winnerIndex, short(r.winner));
    check(`${tag} winner is a real address`, isAddress(r.winner) && r.winner !== zeroAddress);
    check(`${tag} escrow deposit settled`, Number(depState) === 4, `state ${depState}`);
    check(`${tag} escrow buyer matches`, depBuyer.toLowerCase() === r.buyer.toLowerCase());
    check(`${tag} budget handle equals escrow deposit handle`, r.budgetHandle === depAmountHandle);
    check(`${tag} funding handle matches escrow`, r.fundingOkHandle === depFundingHandle);

    const winnerBid = await read(SOTTO_RFQ, ABI, 'getBid', [BigInt(e.id), e.winnerIndex]);
    check(`${tag} winner matches bid #${e.winnerIndex} seller`, winnerBid[0].toLowerCase() === r.winner.toLowerCase());
    const winnerPriceHandle = await read(SOTTO_RFQ, ABI, 'winnerPriceHandle', [BigInt(e.id)]);
    check(`${tag} winner price handle is the winning bid`, winnerPriceHandle === winnerBid[1] && winnerPriceHandle !== `0x${'0'.repeat(64)}`);
  }

  // ACL truth table on RFQ #1 (the 6-bid auction): the on-chain version of "who learns what".
  const r1 = rfqs.get(1);
  if (r1) {
    const ownerAddr = owner;
    const buyerAddr = r1.buyer;
    const bid0 = await read(SOTTO_RFQ, ABI, 'getBid', [1n, 0n]);
    const bid2 = await read(SOTTO_RFQ, ABI, 'getBid', [1n, 2n]);
    const sellerA = bid0[0];
    const sellerC = bid2[0];

    const [ownerBudget, buyerBudget, sellerABudget, sellerCBudget, strangerBudget] = await Promise.all([
      read(SOTTO_RFQ, ABI, 'isBudgetReadable', [1n, ownerAddr]),
      read(SOTTO_RFQ, ABI, 'isBudgetReadable', [1n, buyerAddr]),
      read(SOTTO_RFQ, ABI, 'isBudgetReadable', [1n, sellerA]),
      read(SOTTO_RFQ, ABI, 'isBudgetReadable', [1n, sellerC]),
      read(SOTTO_RFQ, ABI, 'isBudgetReadable', [1n, STRANGER]),
    ]);
    check('ACL: owner cannot read the budget', ownerBudget === false);
    check('ACL: buyer can read the budget', buyerBudget === true);
    check('ACL: losing seller cannot read the budget', sellerABudget === false);
    check('ACL: winning seller cannot read the budget', sellerCBudget === false);
    check('ACL: stranger cannot read the budget', strangerBudget === false);

    const ownerPrices = await Promise.all([0, 1, 2, 3, 4, 5].map((i) => read(SOTTO_RFQ, ABI, 'isPriceReadable', [1n, i, ownerAddr])));
    check('ACL: owner cannot read any of the 6 bids', ownerPrices.every((v) => v === false));

    const [buyerBid0, buyerBid2, sellerABid0, sellerABid2, sellerCBid0, sellerCBid2, strangerBid0, strangerBid2] = await Promise.all([
      read(SOTTO_RFQ, ABI, 'isPriceReadable', [1n, 0n, buyerAddr]),
      read(SOTTO_RFQ, ABI, 'isPriceReadable', [1n, 2n, buyerAddr]),
      read(SOTTO_RFQ, ABI, 'isPriceReadable', [1n, 0n, sellerA]),
      read(SOTTO_RFQ, ABI, 'isPriceReadable', [1n, 2n, sellerA]),
      read(SOTTO_RFQ, ABI, 'isPriceReadable', [1n, 0n, sellerC]),
      read(SOTTO_RFQ, ABI, 'isPriceReadable', [1n, 2n, sellerC]),
      read(SOTTO_RFQ, ABI, 'isPriceReadable', [1n, 0n, STRANGER]),
      read(SOTTO_RFQ, ABI, 'isPriceReadable', [1n, 2n, STRANGER]),
    ]);
    check('ACL: buyer cannot read a losing bid', buyerBid0 === false);
    check('ACL: buyer can read the winning bid', buyerBid2 === true);
    check('ACL: losing seller can read only their own bid', sellerABid0 === true && sellerABid2 === false);
    check('ACL: winning seller can read only their own bid', sellerCBid0 === false && sellerCBid2 === true);
    check('ACL: stranger cannot read any bid', strangerBid0 === false && strangerBid2 === false);
  }

  const failed = results.filter((r) => !r.pass);
  console.log(`\n${results.length - failed.length} of ${results.length} checks passed.`);
  if (failed.length > 0) {
    console.error(`FAILED: ${failed.map((f) => f.name).join('; ')}`);
    process.exitCode = 1;
  } else {
    console.log('All checks passed. The deployment matches the claims in PROOF.md.');
    process.exitCode = 0;
  }
}

try {
  await main();
} catch (error) {
  console.error(`Judge check failed to run: ${error.shortMessage ?? error.message}`);
  process.exitCode = 1;
}

// Some RPC transports leave a handle open; exit cleanly once checks are done.
process.exit(process.exitCode ?? 0);
