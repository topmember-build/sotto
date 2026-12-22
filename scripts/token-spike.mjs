#!/usr/bin/env node
// Phase 0 day 2: prove the settlement asset works on BSC testnet:
//   USDCMock (ERC-20) --shield--> cUSDCMock (ERC-7984) --confidentialTransfer--> second wallet
//   recipient decrypts its own balance; a third-party decrypt of that handle is denied.
//
// Usage:  node scripts/token-spike.mjs [--amount 1000]
// Requires tBNB for gas in .env (see .env.example).

import { existsSync, readFileSync } from 'node:fs';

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
  parseAbi,
  parseUnits,
} from 'viem';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { bscTestnet } from 'viem/chains';

if (existsSync('.env')) {
  for (const line of readFileSync('.env', 'utf8').split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2];
  }
}

const RPC = process.env.BSC_TESTNET_RPC_URL ?? 'https://bsc-testnet.bnbchain.org';
const PK = process.env.BSC_TESTNET_PRIVATE_KEY;
if (!PK) {
  console.error('✖ BSC_TESTNET_PRIVATE_KEY missing. Copy .env.example to .env first.');
  process.exit(1);
}

// Verified on chain 97 by scripts/probe-tokens.mjs: there is NO cUSDT on BSC testnet.
const USDCMOCK = '0xF468c93b4F9c5Fc72698d0674B7C5c61ceD124DC';
const CUSDCMOCK = '0xbD875FBC6048461f703691793049Da082CeF9e78';

const amountArg = process.argv.indexOf('--amount');
const SHIELD_UNITS = parseUnits(amountArg > -1 ? process.argv[amountArg + 1] : '1000', 6); // 1,000 USDC
const TRANSFER_UNITS = SHIELD_UNITS / 4n; // 250 USDC to the recipient

const erc20Abi = parseAbi([
  'function balanceOf(address) view returns (uint256)',
  'function allowance(address,address) view returns (uint256)',
  'function mint(address to, uint256 amount)',
]);

const step = (n, msg) => console.log(`\n[${n}] ${msg}`);

const account = privateKeyToAccount(PK);
const chain = { ...bscFhe, network: RPC };
const publicClient = createPublicClient({ chain: bscTestnet, transport: http(RPC) });
const walletClient = createWalletClient({ account, chain: bscTestnet, transport: http(RPC) });
const sdk = new ZamaSDK(
  createConfig({
    chains: [chain],
    publicClient,
    walletClient,
    relayers: { [chain.id]: node() },
  }),
);

console.log(`• chain   BSC testnet (97)  ${RPC}`);
console.log(`• account ${account.address}`);

/** A second, zero-balance wallet: it signs a decryption permit locally and never sends a tx. */
function sdkFor(pk) {
  const acct = privateKeyToAccount(pk);
  const wc = createWalletClient({ account: acct, chain: bscTestnet, transport: http(RPC) });
  return {
    address: acct.address,
    sdk: new ZamaSDK(createConfig({ chains: [chain], publicClient, walletClient: wc, relayers: { [chain.id]: node() } })),
  };
}

try {
  const tbnb = await publicClient.getBalance({ address: account.address });
  console.log(`• tBNB    ${formatEther(tbnb)}`);
  if (tbnb === 0n) {
    console.error(`\n✖ ${account.address} has no tBNB for gas. Fund it from https://www.bnbchain.org/en/testnet-faucet`);
    process.exit(1);
  }

  step(1, 'Checking USDCMock balance…');
  let usdc = await publicClient.readContract({ address: USDCMOCK, abi: erc20Abi, functionName: 'balanceOf', args: [account.address] });
  console.log(`  balance ${formatUnits(usdc, 6)} USDCMock`);
  if (usdc < SHIELD_UNITS) {
    const need = SHIELD_UNITS - usdc;
    console.log(`  short by ${formatUnits(need, 6)}; trying USDCMock.mint(address,uint256)…`);
    try {
      const hash = await walletClient.writeContract({
        address: USDCMOCK,
        abi: erc20Abi,
        functionName: 'mint',
        args: [account.address, need],
        account,
        chain: bscTestnet,
      });
      const receipt = await publicClient.waitForTransactionReceipt({ hash });
      console.log(`  mint tx ${hash} status=${receipt.status}`);
    } catch (e) {
      console.error(`  ✖ USDCMock.mint is not open: ${e.shortMessage ?? e.message}`);
      console.error(`    Get USDCMock for ${account.address} another way, then re-run.`);
      process.exit(1);
    }
    usdc = await publicClient.readContract({ address: USDCMOCK, abi: erc20Abi, functionName: 'balanceOf', args: [account.address] });
    console.log(`  balance now ${formatUnits(usdc, 6)} USDCMock`);
  }

  step(2, 'Shielding USDCMock → cUSDCMock (approve + wrap, or ERC-1363)…');
  const wrapped = sdk.createWrappedToken(CUSDCMOCK);
  console.log(`  symbol=${await wrapped.symbol()}  decimals=${await wrapped.decimals()}  underlying=${await wrapped.underlying()}`);
  const t0 = Date.now();
  const shielded = await wrapped.shield(SHIELD_UNITS);
  console.log(`  ✓ tx ${shielded.txHash}  status=${shielded.receipt.status}  (${Date.now() - t0} ms)`);
  console.log(`  https://testnet.bscscan.com/tx/${shielded.txHash}`);

  const balAfterShield = await wrapped.balanceOf(account.address);
  console.log(`  confidential balance (decrypted by holder) = ${formatUnits(balAfterShield, 6)} cUSDCMock`);

  step(3, 'Confidential transfer to a fresh recipient wallet (no tBNB, no history)…');
  const recipient = sdkFor(generatePrivateKey());
  console.log(`  recipient ${recipient.address}`);
  const t1 = Date.now();
  const sent = await wrapped.confidentialTransfer(recipient.address, TRANSFER_UNITS);
  console.log(`  ✓ tx ${sent.txHash}  status=${sent.receipt.status}  (${Date.now() - t1} ms)`);
  console.log(`  https://testnet.bscscan.com/tx/${sent.txHash}`);

  step(4, 'Decryption checks…');
  const senderBal = await wrapped.balanceOf(account.address);
  const recipientToken = recipient.sdk.createToken(CUSDCMOCK);
  const recipientBal = await recipientToken.balanceOf(recipient.address);
  console.log(`  sender balance    = ${formatUnits(senderBal, 6)}  (expected ${formatUnits(SHIELD_UNITS - TRANSFER_UNITS, 6)})`);
  console.log(`  recipient balance = ${formatUnits(recipientBal, 6)}  (expected ${formatUnits(TRANSFER_UNITS, 6)})`);

  const recipientHandle = await recipientToken.confidentialBalanceOf(recipient.address);
  let thirdPartyDenied = false;
  try {
    await sdk.decryption.decryptValues([{ encryptedValue: recipientHandle, contractAddress: CUSDCMOCK }]);
  } catch (e) {
    // Only a real NOT_ENTITLED answer counts; a timeout or transport error is not proof of denial.
    const code = e.code ?? e.name ?? 'error';
    thirdPartyDenied = code === 'NOT_ENTITLED';
    console.log(`  third-party decrypt ${thirdPartyDenied ? 'denied' : 'check failed'}: ${code}`);
  }

  const ok =
    balAfterShield === SHIELD_UNITS &&
    senderBal === SHIELD_UNITS - TRANSFER_UNITS &&
    recipientBal === TRANSFER_UNITS &&
    thirdPartyDenied;
  if (!ok) {
    console.error('\n✖ token spike assertions failed');
    process.exit(1);
  }
  console.log('\n✔ cUSDCMock shield → confidentialTransfer → holder-only decryption works on BSC testnet.');
  process.exit(0); // the SDK keeps a keep-alive handle open; exit explicitly so pipelines flush
} catch (error) {
  console.error('\n✖ Token spike failed:', error?.shortMessage ?? error?.message ?? error);
  if (error?.cause) console.error('  cause:', error.cause?.shortMessage ?? error.cause?.message ?? error.cause);
  process.exit(1);
}
