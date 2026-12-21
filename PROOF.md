# Sotto: proof of claims

Every claim in the README is backed by a test, a live transaction, or a saved log. This page says
where. Hashes are shown as recorded by the run scripts (`0x` + first 8 hex + `...` + last 4 hex)
unless a full hash is given; the contracts and every RFQ are readable on chain at the addresses
below.

- Network: BNB Smart Chain testnet (chain 97), RPC `https://bsc-testnet-rpc.publicnode.com`.
- `SottoRFQ(cUSDCMock)`: `0x11168c4ba99335c0759b386f334cd4cbf471b48f` (deployment tx
  `0xd342e717...56c2`, gas 5,431,085; runtime 16,793 B against the 24,576 B EIP-170 limit).
- `SottoEscrow` (created in the constructor): `0xcc71Dc20D89C3f6b2F514B57CE0F53b233b55730`
  (runtime 7,062 B).
- cUSDCMock (confidential settlement asset, ERC-7984): `0xbD875FBC6048461f703691793049Da082CeF9e78`.
- USDCMock (public faucet token behind it): `0xF468c93b4F9c5Fc72698d0674B7C5c61ceD124DC`.
- Live app: https://sotto-eight-iota.vercel.app

## 1. Contract tests

`npm test` in `sotto-spike/`: **23 passing**.

| Suite | Tests | What it proves |
|---|---:|---|
| `test/FHECounter.ts` | 3 | The FHEVM toolchain and mocks work. |
| `test/SottoRFQ.ts` | 11 | Encrypted scoring, budget gate, argmin, ACL: owner, losing sellers and strangers are denied; only the winner index is made public; buyer and winning seller (and only they) can read the winning amount. |
| `test/SottoEscrow.ts` | 9 | Budget ciphertext identity between RFQ and escrow; operator approval required; permissionless attestation that cannot be replayed; underfunded buyer proven `Unfunded` with no bids, no close and no touch on other buyers' funds; forged cleartext and wrong handle rejected; atomic settlement (winner paid, buyer refunded encrypted change, escrow 0); NO_WINNER full refund; zero-bid `reclaimEmpty` rules; direct escrow calls rejected. |

HCU measurements (mock, `FHEVM` gas estimator in the test plugin):

- `close()` with 6 bids (the cap): **10,704,256 HCU**, depth **2,114,000** (limits 20,000,000 /
  5,000,000).
- `finalizeReveal()` plus escrow settlement: **1,334,096 HCU**, depth **586,000**.

Type check: `npm run build:ts` clean. Lint: `npm run lint:ts` clean.

## 2. Live funded auctions on BSC testnet

Both RFQs used the real testnet relayer and KMS, the real cUSDCMock token, and the same deployed
`SottoRFQ` and `SottoEscrow`.

### RFQ #0: 3 bids

| Step | Tx | Gas / result |
|---|---|---|
| Buyer mints 45,000 USDCMock | `0xaf3ea6a2...098e` | 52,587 |
| Buyer shields to 45,000 cUSDCMock | `0x66224d92...725a` | 10.2 s |
| Buyer `setOperator(escrow, uint48.max)` | `0x932b3080...44c3` | 51,234, `isOperator == true` |
| Buyer `createRfq` (encrypted budget 45,000, weights 60/40) | `0x370a0a80...b0d7` | 1,188,499; budget pulled into escrow; RFQ budget handle == escrow amount handle |
| KMS public-decrypts the **funding bit** only | n/a | 3.3 s, `true` |
| Owner (permissionless) `attestFunding()` | `0x40309dca...6826` | 398,415, `RfqFunded`, funding 1, deposit Funded |
| Seller A `submitBid` (42,000, 20 d) | `0x05206fb2...fbed` | 479,304 |
| Seller B `submitBid` (44,000, 5 d) | `0x3bdd3a18...c8c3` | 464,726 |
| Seller C `submitBid` (40,000, 30 d) | `0xf102db98...bc01` | 467,248 |
| Owner (permissionless) `close()` | `0x07f43d5d...3c5a` | 919,855 |
| KMS public-decrypts the **winner index** only | n/a | 13.4 s, index 2 |
| Owner (permissionless) `finalizeReveal()` | `0x88565372...5ced` | 1,242,089; `RfqRevealed(C, 2)` + escrow `WinnerPaid(C)`; deposit Settled |

Settlement: buyer 45,000 to 5,000 (45,000 escrowed, 5,000 change refunded); seller C 0 to 40,000;
losing seller A balance handle `0x0`.

### RFQ #1: 6 bids, the contract maximum

| Step | Tx | Gas / result |
|---|---|---|
| Buyer mints 40,000 USDCMock and shields (5,000 to 45,000 cUSDCMock) | `0x4f631728...ce78`, `0x9f07dfa2...6408` | 52,587, 11.5 s |
| Buyer `createRfq` | `0xcf35bd47...65a5` | 1,145,998; budget handle == escrow amount handle |
| KMS public-decrypts funding bit | n/a | 4.9 s, `true` |
| Owner `attestFunding()` | `0x6b3a6f9c...170f` | 398,427 |
| Six sealed bids A to F | `0x48ece4e0...68d2`, `0x064b90f8...504d`, `0xed83cf67...813f`, `0xfb744d1f...a810`, `0x1493f97b...b0e6`, `0x99578d8d...863f` | 464,738 to 479,304 each |
| Owner `close()`, first live 6-bid close | `0x82dc3f85...f4a` | **1,601,104** |
| KMS public-decrypts winner index | n/a | 14.1 s, index 2 |
| Owner `finalizeReveal()` and settlement | `0x934d1557...c449` | 1,216,676; `RfqRevealed(C, 2)` + `WinnerPaid(C)`; deposit Settled |

Bid scores (encrypted in the contract, plain here for the reader):
C 2,401,200; E 2,461,400; A 2,520,800; F 2,580,400; B 2,640,200; D 46,000 is over the 45,000 budget
and excluded by the encrypted gate. C wins at 40,000.

Settlement: buyer 45,000 to 5,000; seller C 40,000 to 80,000 (received 40,000); losing seller A
balance handle `0x0`.

### Live blindness: ACL view plus real relayer denials

| Check | RFQ #0 | RFQ #1 |
|---|---|---|
| Winning amount readable by buyer | ALLOW, 40,000 | ALLOW, 40,000 |
| Winning amount readable by winning seller | ALLOW, 40,000 | ALLOW, 40,000 |
| Winning amount readable by owner | DENY `NOT_ENTITLED` | DENY `NOT_ENTITLED` |
| Winning amount readable by losing seller A | DENY `NOT_ENTITLED` | DENY `NOT_ENTITLED` |
| Losing bid (index 0) readable by buyer | DENY `NOT_ENTITLED` | DENY `NOT_ENTITLED` |
| Losing bid (index 0) readable by owner | DENY `NOT_ENTITLED` | DENY `NOT_ENTITLED` |
| Losing bid (index 0) readable by winner C | DENY `NOT_ENTITLED` | DENY `NOT_ENTITLED` |
| Budget readable by owner | n/a | DENY `NOT_ENTITLED` (ACL `false`) |

Across both live auctions, the only values ever public-decrypted were one funding bit per RFQ and
one winner index per RFQ.

## 3. Web app

- Deployed at https://sotto-eight-iota.vercel.app (Vercel, Next.js 16.5.3, React 19.3.1, viem
  2.55.19, `@zama-fhe/sdk` 3.9.2).
- Build: `next build` clean, routes `/`, `/buyer`, `/seller`, `/observer`, `/rfq/[id]`,
  `/api/rpc`, `/icon.svg`.
- Headers: `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy:
  require-corp` verified on the deployment.
- Browser verification (in-app Chromium against the deployed URL): `/`, `/observer` and `/rfq/1`
  render live chain data with zero console errors.
- Not verified by an agent: wallet-connected click paths and the under-90-second stranger
  walkthrough (GATE C). The agent harness has no EIP-1193 wallet. The same SDK calls those
  buttons wrap are the ones exercised live by `scripts/sotto-testnet.mjs`.

## 4. Nym mixnet

All raw output is in `evidence/nym/` and the analysis is in [ROUTING.md](ROUTING.md).

| Claim | Evidence |
|---|---|
| Every app-phase request rides the tunnel | Flow inventory in ROUTING.md section 2; detector summary in the latency and GATE D runs. Hosts: BSC testnet RPC, Sepolia RPC (the SDK's `KMSGeneration` key check), the Zama relayer and the Zama key bucket. |
| The bypass detector catches a deliberate clearnet leak | `node --test scripts/nym/bypass.test.mjs`: 5 of 5 pass, including a planted direct RPC connection during the app phase that throws `BypassDetectedError`. |
| A live mixnet smoke test stays clean | `node --test scripts/nym/mixnet.test.mjs` (viem read, raw global fetch to an allowlisted host, refused non-allowlisted host, zero bypasses). |
| Ranged FHE key and CRS fetch is byte-exact and cached | `node --test scripts/nym/fhe-key.test.mjs`: 2 of 2 pass. |
| Source IP changes through the mixnet | `evidence/nym/ip-diff.txt`: direct `102.91.4.240`, mixnet exit `89.36.161.169`. |
| Latency of real flows, direct vs mixnet, 5 runs each | `evidence/nym/latency.json` and the table in ROUTING.md section 5. |
| Cold FHE key and CRS fetch over the mixnet | `evidence/nym/fhe-key-cold.log` and ROUTING.md section 6. |
| A complete funded RFQ runs over the mixnet (GATE D) | PASS on RFQ #3 (`evidence/nym/e2e-rfq.log`, `evidence/nym/e2e-rfq.json`, ROUTING.md section 7): 229 mixnet calls, 0 bypasses, 13 of 13 checks `[ok]`, 471.8 s including the 210 s deadline wait. Buyer and winner read 900; six live denials `NOT_ENTITLED`. |
| The mixnet client survives a stalled request without falling back to clearnet | `createResilientFetch` in `scripts/nym/transport.mjs`: 40 s bounded attempts, 3 tries through `mixFetch` only, duplicate raw-tx broadcasts mapped to their own hash. Added after the first GATE D attempt died on one unanswered viem request (RFQ #2 on chain is the artifact). |

## 5. Not yet proven

- GATE C: a stranger completing buyer, three bids, close and decrypt in under 90 seconds on the
  deployed app. Needs a human with a browser wallet and testnet tBNB.
- Mainnet deployment and an external audit.
- The browser app routing through the mixnet (the Node reference client is the tested path).
