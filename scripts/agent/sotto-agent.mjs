#!/usr/bin/env node
// Sotto seller agent CLI: watch funded RFQs, price from a private cost model, seal a bid on
// SottoRFQ, register an ERC-8004 identity, record a completed deal, and withdraw proceeds.
//
//   node scripts/agent/sotto-agent.mjs price    [--model scripts/agent/cost-model.example.json]
//   node scripts/agent/sotto-agent.mjs watch    [--lookback 8] [--mixnet]
//   node scripts/agent/sotto-agent.mjs bid      --rfq <id> [--model path] [--mixnet]
//   node scripts/agent/sotto-agent.mjs status   [--mixnet]
//   node scripts/agent/sotto-agent.mjs register [--mixnet]
//   node scripts/agent/sotto-agent.mjs record   --rfq <id> [--mixnet]   (buyer wallet rates the agent)
//   node scripts/agent/sotto-agent.mjs withdraw [--amount <cUSDC>] [--mixnet]  (default: whole balance)
//
// The agent key lives in .sotto-wallets.json (created on first use, gitignored); the agentId is
// kept in .sotto-agent.json (gitignored). With --mixnet every request, including encrypt,
// decrypt, ERC-8004 writes and BSC RPC, rides the Nym mixnet through the fail-closed transport.
// Private keys and cost-model internals are never printed.

import { existsSync, readFileSync } from 'node:fs';

import { ZamaSDK } from '@zama-fhe/sdk';
import { bscTestnet as bscFhe } from '@zama-fhe/sdk/chains';
import { node } from '@zama-fhe/sdk/node';
import { createConfig } from '@zama-fhe/sdk/viem';
import { createPublicClient, createWalletClient, formatEther, http, parseUnits } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { bscTestnet, sepolia } from 'viem/chains';

import { ALLOWED_HOSTS, SEPOLIA_RPC, enterMixnetApp, withMixnetChain } from '../nym/transport.mjs';
import { asSdkKey, DEFAULT_KEY_CACHE, getFheKeyOverMixnet } from '../nym/fhe-key.mjs';
import {
  CONF_TOKEN_ABI,
  DEFAULT_MODEL_FILE,
  ERC20_ABI,
  ERC8004,
  SOTTO,
  confidentialBalance,
  ensureAgentIdentity,
  findOpenRfqs,
  fmt,
  fmtUsdc,
  loadAgentState,
  loadModel,
  loadOrCreateAgentKey,
  loadRfqAbi,
  loadWalletKey,
  placeBid,
  readAgentIdentity,
  saveAgentState,
  usd,
  withdrawProceeds,
} from './agent-core.mjs';
import { planBid } from './cost-model.mjs';
import { REPUTATION_ABI, readReputation, recordDeal } from './erc8004.mjs';

if (existsSync('.env')) {
  for (const line of readFileSync('.env', 'utf8').split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2];
  }
}

const RPC = process.env.BSC_TESTNET_RPC_URL ?? 'https://bsc-testnet-rpc.publicnode.com';
const argv = process.argv.slice(2);
const cmd = argv[0] && !argv[0].startsWith('--') ? argv[0] : 'help';
const opt = (name, fallback) => {
  const i = argv.indexOf(`--${name}`);
  return i > -1 ? argv[i + 1] : fallback;
};
const has = (name) => argv.includes(`--${name}`);
const MIXNET = has('mixnet');
const MODEL_FILE = opt('model', DEFAULT_MODEL_FILE);

const HELP = `Sotto seller agent

  price    [--model path]             price a bid from the private cost model (no network)
  watch    [--lookback n] [--mixnet]  list funded RFQs open for the agent's sealed bid
  bid      --rfq id [--model path] [--mixnet]
  status   [--mixnet]                 agent address, identity, balances, public deal count
  register [--mixnet]                 register the agent on ERC-8004 (once)
  record   --rfq id [--mixnet]        buyer wallet records the completed deal on ERC-8004
  withdraw [--amount cUSDC] [--mixnet]  unshield cUSDCMock proceeds to public USDCMock
`;

/** Open clients on either the direct RPC or the fail-closed Nym mixnet transport. */
async function withChain(fn, { sdk = false } = {}) {
  let app = null;
  let mixKey = null;
  let transport = http(RPC);
  let chain = { ...bscFhe, network: RPC };
  if (MIXNET) {
    app = await enterMixnetApp({ allowHosts: [...new Set([...ALLOWED_HOSTS, new URL(RPC).hostname])], quiet: true });
    console.log(`[nym] tunnel ready in ${app.setupSeconds.toFixed(1)}s; every request goes through the mixnet`);
    mixKey = await getFheKeyOverMixnet({
      mixFetch: app.fetch,
      cachePrefix: DEFAULT_KEY_CACHE,
      log: (s) => console.log(s.trim()),
    });
    transport = app.transport(RPC);
  }
  const publicClient = createPublicClient({ chain: bscTestnet, transport });
  if (MIXNET) {
    // Give the SDK's internal clients the same mixnet transport (longer than viem's 10 s default).
    const sepoliaClient = createPublicClient({ chain: sepolia, transport: app.transport(SEPOLIA_RPC) });
    chain = withMixnetChain(bscFhe, publicClient, sepoliaClient);
  }
  const read = (address, abi, functionName, args = []) =>
    publicClient.readContract({ address, abi, functionName, args });
  const makeWallet = (pk) => {
    const account = privateKeyToAccount(pk);
    const walletClient = createWalletClient({ account, chain: bscTestnet, transport });
    const relayers = sdk
      ? { [chain.id]: node({ ...(mixKey ? { fheEncryptionKey: asSdkKey(mixKey) } : {}), timeout: 180_000 }) }
      : undefined;
    const zama = sdk ? new ZamaSDK(createConfig({ chains: [chain], publicClient, walletClient, relayers })) : null;
    return { account, walletClient, sdk: zama };
  };
  const sendWith =
    (wallet) =>
    async ({ address, abi, functionName, args }) => {
      const hash = await wallet.walletClient.writeContract({
        address,
        abi,
        functionName,
        args,
        account: wallet.account,
        chain: bscTestnet,
        gasPrice: await publicClient.getGasPrice(),
      });
      const receipt = await publicClient.waitForTransactionReceipt({ hash, timeout: 180_000 });
      if (receipt.status !== 'success') throw new Error(`${functionName} reverted: ${hash}`);
      console.log(`  tx ${functionName}: ${hash} (gas ${receipt.gasUsed}, block ${receipt.blockNumber})`);
      return receipt;
    };
  try {
    return await fn({ publicClient, read, makeWallet, sendWith });
  } finally {
    if (app) {
      const summary = await app.close();
      console.log(
        `[nym] bypass detector: ${summary.bypasses === 0 ? 'CLEAN' : 'FAILED'} (bypasses=${summary.bypasses}, mixnet calls=${app.calls.length}, blocked=${app.blocked.length})`,
      );
      if (summary.bypasses !== 0) throw new Error('mixnet bypass detector failed');
    }
  }
}

async function main() {
  if (cmd === 'help' || cmd === '--help' || cmd === '-h') {
    console.log(HELP);
    return;
  }

  if (cmd === 'price') {
    const plan = planBid(loadModel(MODEL_FILE));
    console.log(`sealed bid: price ${fmtUsdc(plan.price)}, delivery ${plan.days} days (model ${MODEL_FILE})`);
    return;
  }

  const agentKey = loadOrCreateAgentKey();
  const agentAccount = privateKeyToAccount(agentKey);
  const abi = loadRfqAbi();

  if (cmd === 'watch') {
    await withChain(async ({ publicClient, read }) => {
      const block = await publicClient.getBlock();
      const open = await findOpenRfqs({
        read,
        abi,
        agent: agentAccount.address,
        lookback: Number(opt('lookback', '8')),
        now: block.timestamp,
      });
      console.log(`agent ${agentAccount.address}: ${open.length} open funded RFQ(s) it can bid on`);
      for (const r of open) {
        console.log(`  #${r.id}  bids ${r.bidCount}/6  deadline ${new Date(Number(r.deadline) * 1000).toISOString()}`);
      }
    });
    return;
  }

  if (cmd === 'bid') {
    const rfqId = opt('rfq');
    if (rfqId === undefined) throw new Error('bid needs --rfq <id>');
    const model = loadModel(MODEL_FILE);
    await withChain(
      async ({ publicClient, read, makeWallet, sendWith }) => {
        const wallet = makeWallet(agentKey);
        const block = await publicClient.getBlock();
        const result = await placeBid({
          read,
          send: sendWith(wallet),
          blockTimestamp: Number(block.timestamp),
          sdk: wallet.sdk,
          account: wallet.account,
          abi,
          rfqId: BigInt(rfqId),
          model,
          log: (s) => console.log(s),
        });
        const view = await read(SOTTO.rfq, abi, 'getRfq', [BigInt(rfqId)]);
        console.log(`bid recorded: RFQ #${result.rfqId} index ${result.index}; RFQ now has ${view.bidCount}/6 bids`);
      },
      { sdk: true },
    );
    return;
  }

  if (cmd === 'register') {
    const state = loadAgentState();
    await withChain(async ({ read, sendWith }) => {
      const wallet = makeWallet(agentKey);
      const res = await ensureAgentIdentity({
        read,
        send: sendWith(wallet),
        owner: wallet.account.address,
        state,
        saveState: saveAgentState,
        image: 'https://sotto-eight-iota.vercel.app/icon.svg',
        log: (s) => console.log(s),
      });
      console.log(
        `agentId ${res.agentId} on ${ERC8004.agentRegistry} (${res.reused ? 'already registered' : 'newly registered'})`,
      );
    });
    return;
  }

  if (cmd === 'record') {
    const rfqId = opt('rfq');
    if (rfqId === undefined) throw new Error('record needs --rfq <id>');
    const state = loadAgentState();
    if (state.agentId === undefined) throw new Error('agent is not registered yet: run register first');
    await withChain(async ({ read, makeWallet, sendWith }) => {
      const view = await read(SOTTO.rfq, abi, 'getRfq', [BigInt(rfqId)]);
      if (!view.revealed) throw new Error(`RFQ #${rfqId} is not settled yet`);
      if (view.winner.toLowerCase() !== agentAccount.address.toLowerCase()) {
        throw new Error(`RFQ #${rfqId} was not won by the agent (winner ${view.winner})`);
      }
      const buyer = makeWallet(loadWalletKey('buyer'));
      const before = await readReputation({ read, agentId: state.agentId });
      const rec = await recordDeal({ send: sendWith(buyer), agentId: state.agentId, rfqId: BigInt(rfqId) });
      const lastIndex = await read(ERC8004.reputationRegistry, REPUTATION_ABI, 'getLastIndex', [
        BigInt(state.agentId),
        buyer.account.address,
      ]);
      const after = await readReputation({ read, agentId: state.agentId });
      console.log(
        `buyer ${buyer.account.address} recorded deal RFQ #${rfqId} for agentId ${rec.agentId} (feedback index ${Number(lastIndex)}, tx ${rec.txHash})`,
      );
      console.log(
        `public deal count ${before.dealCount} -> ${after.dealCount}; rating ${after.summaryValue} (decimals ${after.summaryValueDecimals})`,
      );
    });
    return;
  }

  if (cmd === 'status') {
    const state = loadAgentState();
    await withChain(
      async ({ publicClient, read, makeWallet }) => {
        const wallet = makeWallet(agentKey);
        const address = wallet.account.address;
        console.log(`agent wallet      ${address}`);
        console.log(`tBNB              ${formatEther(await publicClient.getBalance({ address }))}`);
        console.log(`USDCMock (public) ${fmt(await read(SOTTO.usdc, ERC20_ABI, 'balanceOf', [address]))}`);
        console.log(
          `cUSDCMock         ${fmt(await confidentialBalance(wallet.sdk, address))} (decrypted by the agent only)`,
        );
        console.log(`balance handle    ${await read(SOTTO.cusdc, CONF_TOKEN_ABI, 'confidentialBalanceOf', [address])}`);
        if (state.agentId === undefined) {
          console.log('ERC-8004          not registered (run register)');
          return;
        }
        const identity = await readAgentIdentity({ read, agentId: state.agentId });
        const rep = await readReputation({ read, agentId: state.agentId });
        console.log(
          `ERC-8004 agentId  ${identity.agentId} owner ${identity.owner} (${identity.registration?.name ?? 'registration unreadable'})`,
        );
        console.log(
          `public deal count ${rep.dealCount}; average rating ${rep.summaryValue} (decimals ${rep.summaryValueDecimals})`,
        );
      },
      { sdk: true },
    );
    return;
  }

  if (cmd === 'withdraw') {
    const amountArg = opt('amount');
    const amount = amountArg === undefined ? undefined : parseUnits(String(amountArg), 6);
    await withChain(
      async ({ read, makeWallet }) => {
        const wallet = makeWallet(agentKey);
        const res = await withdrawProceeds({
          sdk: wallet.sdk,
          read,
          account: wallet.account,
          amount,
          log: (s) => console.log(s),
        });
        console.log(
          `withdrew ${fmt(res.amount)} USDCMock; public USDCMock ${fmt(res.usdcBefore)} -> ${fmt(res.usdcAfter)}; cUSDCMock left ${fmt(res.balanceAfter)}`,
        );
      },
      { sdk: true },
    );
    return;
  }

  throw new Error(`unknown command "${cmd}"\n\n${HELP}`);
}

main()
  .then(() => process.exit(0))
  .catch((e) => {
    console.error(`sotto-agent ${cmd} failed:`, e?.shortMessage ?? e?.message ?? e);
    if (e?.cause) console.error('  cause:', e.cause?.shortMessage ?? e.cause?.message ?? e.cause);
    process.exit(1);
  });
