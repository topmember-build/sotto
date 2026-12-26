#!/usr/bin/env node
// Read-only post-settlement auditor for a Sotto RFQ: on-chain ACL truth table + live relayer
// decryptions for every role whose key is available locally (SottoRFQ owner, buyer, sellers in
// .sotto-wallets.json, a random stranger). Sends no transactions.
//   node scripts/verify-settled-rfq.mjs <rfqId> [--expect-file path] [--save]
// Roles come from chain state (getRfq().buyer, getBid().seller), never from key names.
// Every decryption result is compared with the public walkthrough inputs in the expect file;
// every denial only counts if the relayer answered NOT_ENTITLED (a timeout or 5xx fails the check).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';

import { ZamaSDK } from '@zama-fhe/sdk';
import { bscTestnet as bscFhe } from '@zama-fhe/sdk/chains';
import { node } from '@zama-fhe/sdk/node';
import { createConfig } from '@zama-fhe/sdk/viem';
import { createPublicClient, createWalletClient, formatEther, http } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { bscTestnet } from 'viem/chains';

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
const RPC = process.env.BSC_TESTNET_RPC_URL ?? 'https://bsc-testnet-rpc.publicnode.com';
const SOTTO_RFQ = '0x088a1c5d93a06fe43a28dfbf3b845d34e4a842d3';
const ESCROW = '0x6cE3f44522c5d0800ce3F209615ffb6Dab9c3dBE';
const UI_STRANGER = '0x000000000000000000000000000000000000dEaD';
const PK = process.env.BSC_TESTNET_PRIVATE_KEY;
if (!PK) throw new Error('BSC_TESTNET_PRIVATE_KEY missing');
const ABI = JSON.parse(readFileSync('artifacts/contracts/SottoRFQ.sol/SottoRFQ.json', 'utf8')).abi;
const ESCROW_ABI = JSON.parse(readFileSync('artifacts/contracts/SottoEscrow.sol/SottoEscrow.json', 'utf8')).abi;

const usd = (s) => BigInt(s) * 1_000_000n;
const same = (a, b) => String(a).toLowerCase() === String(b).toLowerCase();
const errorText = (e) => {
  const parts = [];
  for (let c = e, d = 0; c && d < 6; d++, c = c.cause) parts.push(`${c.code ?? c.name ?? 'error'}: ${c.shortMessage ?? c.message ?? String(c)}`);
  // Evidence files are plain ASCII text: keep em/en dashes out of captured SDK error strings.
  return parts.join(' <- ').replace(/[\u2013\u2014]/g, '-');
};

const publicClient = createPublicClient({ chain: bscTestnet, transport: http(RPC, { timeout: 30_000, retryCount: 2 }) });
const chain = { ...bscFhe, network: RPC };
const wallets = JSON.parse(readFileSync('.sotto-wallets.json', 'utf8'));
const makeKey = (label, pk) => {
  const account = privateKeyToAccount(pk.startsWith('0x') ? pk : `0x${pk}`);
  const walletClient = createWalletClient({ account, chain: bscTestnet, transport: http(RPC, { timeout: 30_000 }) });
  const sdk = new ZamaSDK(createConfig({ chains: [chain], publicClient, walletClient, relayers: { [chain.id]: node({ timeout: 120_000 }) } }));
  return { label, account, sdk };
};
const keyring = [
  makeKey('owner .env key', PK),
  makeKey('book buyer key', wallets.buyer),
  ...wallets.sellers.slice(0, 6).map((pk, i) => makeKey(`book seller ${String.fromCharCode(65 + i)} key`, pk)),
  makeKey('random stranger key', '0x' + '11'.repeat(32)),
];

const read = (address, abi, functionName, args = []) => publicClient.readContract({ address, abi, functionName, args });
const userDecrypt = async (w, handle) => {
  const clear = await w.sdk.decryption.decryptValues([{ encryptedValue: handle, contractAddress: SOTTO_RFQ }], { timeout: 90_000 });
  return BigInt(clear[handle]);
};

const count = await read(SOTTO_RFQ, ABI, 'rfqCount');
const id = BigInt(process.argv[2] ?? String(count - 1n));
const expectFile = arg('expect-file', null);
const expect = expectFile ? JSON.parse(readFileSync(expectFile, 'utf8')) : null;
const chainId = await publicClient.getChainId();
const head = await publicClient.getBlockNumber();
const stamp = new Date().toISOString();
const out = [];
const log = (s = '') => {
  console.log(s);
  out.push(s);
};

log(`# Post-settlement verification (read-only), ${stamp}`);
log(`chain ${chainId}, block ${head}, SottoRFQ ${SOTTO_RFQ}, SottoEscrow ${ESCROW}, RFQ #${id}`);
log(`expected inputs: ${expectFile ?? '(none; values reported without PASS/FAIL comparison)'}`);
const r = await read(SOTTO_RFQ, ABI, 'getRfq', [id]);
const d = await read(ESCROW, ESCROW_ABI, 'getDeposit', [id]);
const DEPOSIT_STATES = ['None', 'Pending', 'Funded', 'Unfunded', 'Settled'];
const n = Number(r.bidCount);
const winnerIndex = Number(r.winnerIndex);
const rawBids = [];
for (let i = 0; i < n; i++) rawBids.push(await read(SOTTO_RFQ, ABI, 'getBid', [id, BigInt(i)]));
const bids = rawBids.map((b) => ({ seller: b.seller ?? b[0], priceHandle: b.priceHandle ?? b[1], deliveryDaysHandle: b.deliveryDaysHandle ?? b[2] }));
const winnerPriceHandle = await read(SOTTO_RFQ, ABI, 'winnerPriceHandle', [id]);
log(`buyer ${r.buyer} deadline ${new Date(Number(r.deadline) * 1000).toISOString()} bids ${n} funding ${r.funding} closed ${r.closed} revealed ${r.revealed} winnerIndex ${winnerIndex} winner ${r.winner}`);
log(`deposit state ${DEPOSIT_STATES[Number(d[3])] ?? d[3]} (${d[3]})`);
log(`handles: budget ${r.budgetHandle}; wPrice ${r.wPriceHandle}; wSpeed ${r.wSpeedHandle}; winnerIdx ${r.winnerIdxHandle}; fundingOk ${r.fundingOkHandle}; winnerPrice ${winnerPriceHandle}`);
for (let i = 0; i < n; i++) log(`bid[${i}] seller ${bids[i].seller} priceHandle ${bids[i].priceHandle} daysHandle ${bids[i].deliveryDaysHandle}`);

// Roles derived from chain state, keys matched by address.
const roleOf = (addr) => {
  const roles = [];
  if (same(addr, r.buyer)) roles.push('buyer');
  if (same(addr, keyring[0].account.address)) roles.push('SottoRFQ owner');
  const bi = bids.findIndex((b) => same(b.seller, addr));
  if (bi >= 0) roles.push(`bidder #${bi}`);
  return roles;
};
log('\n## Local keys and their on-chain roles for this RFQ');
for (const k of keyring) {
  const bal = await publicClient.getBalance({ address: k.account.address });
  const roles = roleOf(k.account.address);
  k.roles = roles;
  log(`${k.label.padEnd(22)} ${k.account.address} ${formatEther(bal)} tBNB roles: ${roles.length ? roles.join(' + ') : 'none (not a party)'}`);
}
const keyFor = (addr) => keyring.find((k) => same(k.account.address, addr)) ?? null;
const buyerKey = keyFor(r.buyer);
const bidderKeys = bids.map((b) => keyFor(b.seller));
const ownerIsBuyer = same(keyring[0].account.address, r.buyer);
const ownerBidIndex = bids.findIndex((b) => same(b.seller, keyring[0].account.address));
log(`\nowner .env key is the buyer of this RFQ: ${ownerIsBuyer ? 'YES (same address holds both roles)' : 'no'}`);
log(`owner .env key is a bidder of this RFQ: ${ownerBidIndex >= 0 ? `YES, bidder #${ownerBidIndex}${ownerBidIndex === winnerIndex ? ' (winner)' : ''}` : 'no'}`);
log(`keys held for bidders: ${bidderKeys.map((k, i) => `#${i} ${k ? k.label : 'none'}`).join('; ')}`);

// 1. Public decryption of the winner index, as the app does.
const pub = await keyring[0].sdk.decryption.decryptPublicValues([r.winnerIdxHandle], { timeout: 90_000 });
const publicWinnerIndex = Number(Object.values(pub.clearValues)[0]);
const pubOk = publicWinnerIndex === winnerIndex && (!expect || publicWinnerIndex === expect.winnerIndex);
log(`\nPUBLIC winnerIdxHandle decrypt -> ${publicWinnerIndex} (on-chain winnerIndex ${winnerIndex}) ${pubOk ? 'PASS' : 'FAIL'}`);

// 2. On-chain ACL truth table, one row per unique address.
log('\n## On-chain ACL (isBudgetReadable / isPriceReadable), one row per unique address');
const actorMap = new Map();
const addActor = (addr, label) => {
  const k = addr.toLowerCase();
  if (!actorMap.has(k)) actorMap.set(k, { address: addr, labels: [] });
  if (!actorMap.get(k).labels.includes(label)) actorMap.get(k).labels.push(label);
};
addActor(keyring[0].account.address, 'SottoRFQ owner');
addActor(r.buyer, 'buyer');
bids.forEach((b, i) => addActor(b.seller, `bidder #${i}`));
for (const k of keyring) addActor(k.account.address, k.label);
addActor(UI_STRANGER, 'stranger shown in app');
const aclRows = [];
for (const { address, labels } of actorMap.values()) {
  const budget = await read(SOTTO_RFQ, ABI, 'isBudgetReadable', [id, address]);
  const cells = [];
  for (let i = 0; i < n; i++) cells.push(await read(SOTTO_RFQ, ABI, 'isPriceReadable', [id, i, address]));
  aclRows.push({ address, labels, budget, bids: cells });
  log(`${labels.join(' + ').padEnd(46)} ${address} budget=${budget ? 'ALLOW' : 'deny '} ${cells.map((c, i) => `#${i}=${c ? 'ALLOW' : 'deny '}`).join(' ')}`);
}

// 3. Live relayer decryptions + denials.
log('\n## Live relayer decryptions / denials (user decryption via https://relayer.testnet.zama.org)');
const relayLog = [];
const checks = [];
const skipped = [];
const attempt = async (label, w, handle, expected) => {
  const denyExpected = expected === 'denied';
  try {
    const v = await userDecrypt(w, handle);
    const ok = !denyExpected && (expected === undefined || v === BigInt(expected));
    log(`${ok ? 'PASS' : 'FAIL'} ${label}: decrypted ${v}${!denyExpected && expected !== undefined ? ` (expected ${expected})` : ''}`);
    relayLog.push({ label, outcome: ok ? 'decrypted-as-expected' : 'UNEXPECTED-DECRYPT', value: v.toString(), expected: String(expected) });
    checks.push(ok);
  } catch (e) {
    const code = e?.code ?? e?.name ?? 'error';
    const ok = denyExpected && code === 'NOT_ENTITLED';
    log(`${ok ? 'PASS' : 'FAIL'} ${label}: ${ok ? 'DENIED (NOT_ENTITLED)' : `${code}: ${errorText(e).slice(0, 200)}`}${denyExpected ? '' : ` (expected ${expected})`}`);
    relayLog.push({ label, outcome: ok ? 'denied-not-entitled' : 'FAILED', code, error: errorText(e).slice(0, 300) });
    checks.push(ok);
  }
};

const expBid = (i) => expect?.bids?.[i];
if (expect) {
  // Buyer role.
  if (buyerKey) {
    const B = buyerKey.label;
    await attempt(`buyer (${B}) decrypts own budget handle`, buyerKey, r.budgetHandle, usd(expect.budget));
    await attempt(`buyer (${B}) decrypts own weight (price) handle`, buyerKey, r.wPriceHandle, BigInt(expect.wPrice));
    await attempt(`buyer (${B}) decrypts own weight (speed) handle`, buyerKey, r.wSpeedHandle, BigInt(expect.wSpeed));
    if (winnerIndex >= 0 && winnerIndex < n) {
      await attempt(`buyer (${B}) decrypts winnerPriceHandle`, buyerKey, winnerPriceHandle, usd(expBid(winnerIndex).price));
      await attempt(`buyer (${B}) decrypts winning bid daysHandle`, buyerKey, bids[winnerIndex].deliveryDaysHandle, 'denied');
    }
    for (let i = 0; i < n; i++) {
      if (i === winnerIndex) continue;
      await attempt(`buyer (${B}) decrypts losing bid[${i}] priceHandle`, buyerKey, bids[i].priceHandle, 'denied');
      await attempt(`buyer (${B}) decrypts losing bid[${i}] daysHandle`, buyerKey, bids[i].deliveryDaysHandle, 'denied');
    }
  } else {
    skipped.push(`buyer ${r.buyer}: key not in workspace`);
  }

  // Bidder roles whose keys are held locally: own bid readable, everything else sealed.
  for (let i = 0; i < n; i++) {
    const k = bidderKeys[i];
    if (!k) {
      skipped.push(`bidder #${i} ${bids[i].seller} own-bid decrypt: key not in workspace (on-chain ACL for #${i}: ${aclRows.find((x) => same(x.address, bids[i].seller))?.bids[i] ? 'ALLOW' : 'deny'})`);
      continue;
    }
    await attempt(`bidder #${i} (${k.label}) decrypts own priceHandle`, k, bids[i].priceHandle, usd(expBid(i).price));
    await attempt(`bidder #${i} (${k.label}) decrypts own daysHandle`, k, bids[i].deliveryDaysHandle, BigInt(expBid(i).days));
    if (i === winnerIndex) {
      await attempt(`bidder #${i} (${k.label}, winning seller) decrypts winnerPriceHandle`, k, winnerPriceHandle, usd(expBid(i).price));
    }
    await attempt(`bidder #${i} (${k.label}) decrypts budget handle`, k, r.budgetHandle, 'denied');
    for (let j = 0; j < n; j++) {
      if (j === i) continue;
      if (j === winnerIndex) await attempt(`bidder #${i} (${k.label}) decrypts winnerPriceHandle`, k, winnerPriceHandle, i === winnerIndex ? usd(expBid(j).price) : 'denied');
      await attempt(`bidder #${i} (${k.label}) decrypts other bid[${j}] priceHandle`, k, bids[j].priceHandle, 'denied');
    }
  }

  // Platform owner if it is a different address from the buyer. When the owner key is also a
  // bidder, the owner role's handles are already checked exactly in that bidder's block above.
  if (!ownerIsBuyer) {
    const o = keyring[0];
    if (ownerBidIndex >= 0) {
      log(`owner-role checks: owner key is bidder #${ownerBidIndex} (${ownerBidIndex === winnerIndex ? 'winner' : 'losing bidder'}); ownership adds no reads beyond its bidder block above (budget denied; other bids denied; ${ownerBidIndex === winnerIndex ? 'own bid and winnerPriceHandle allowed as winning seller' : 'viewer/winner price handles denied'})`);
    } else {
      await attempt(`SottoRFQ owner (${o.label}) decrypts budget handle`, o, r.budgetHandle, 'denied');
      await attempt(`SottoRFQ owner (${o.label}) decrypts winnerPriceHandle`, o, winnerPriceHandle, 'denied');
      for (let i = 0; i < n; i++) await attempt(`SottoRFQ owner (${o.label}) decrypts bid[${i}] priceHandle`, o, bids[i].priceHandle, 'denied');
    }
  }

  // Every other local key (book buyer, book sellers that did not bid, random stranger): not a party.
  for (const k of keyring) {
    if (k.roles.length > 0) continue;
    await attempt(`${k.label} (not a party) decrypts budget handle`, k, r.budgetHandle, 'denied');
    await attempt(`${k.label} (not a party) decrypts winnerPriceHandle`, k, winnerPriceHandle, 'denied');
    for (let i = 0; i < n; i++) await attempt(`${k.label} (not a party) decrypts bid[${i}] priceHandle`, k, bids[i].priceHandle, 'denied');
  }
}

const passed = pubOk && checks.length > 0 && checks.every(Boolean);
log(`\nrelay checks passed: ${checks.filter(Boolean).length}/${checks.length}`);
for (const s of skipped) log(`SKIPPED ${s}`);
log(`RESULT ${passed ? 'PASS' : 'FAIL'}${skipped.length ? ' (all checkable checks passed; bidder own-bid checks skipped where keys are not held)' : ''}`);

const dir = arg('save-dir', 'evidence/live/gatec-2026-12-26');
if (process.argv.includes('--save')) {
  mkdirSync(dir, { recursive: true });
  writeFileSync(`${dir}/post-settlement-verify-rfq${id}.log`, out.join('\n') + '\n');
  writeFileSync(
    `${dir}/post-settlement-verify-rfq${id}.json`,
    JSON.stringify(
      {
        at: stamp,
        chainId,
        block: head.toString(),
        rfq: id.toString(),
        contract: SOTTO_RFQ,
        escrow: ESCROW,
        handles: { budget: r.budgetHandle, wPrice: r.wPriceHandle, wSpeed: r.wSpeedHandle, winnerIdx: r.winnerIdxHandle, fundingOk: r.fundingOkHandle, winnerPrice: winnerPriceHandle },
        bids,
        winnerIndex,
        publicWinnerIndex,
        ownerIsBuyer,
        acl: aclRows,
        relay: relayLog,
        checksPassed: checks.filter(Boolean).length,
        checksTotal: checks.length,
        skipped,
        passed,
      },
      null,
      2,
    ) + '\n',
  );
  console.log(`saved to ${dir}/post-settlement-verify-rfq${id}.{log,json}`);
}
process.exit(passed ? 0 : 2);
