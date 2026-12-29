# Sotto: proof of claims

Every claim in the README is backed by a test, a live transaction, or a saved log. This page says
where. Hashes are shown as recorded by the run scripts (`0x` + first 8 hex + `...` + last 4 hex)
unless a full hash is given; the contracts and every RFQ are readable on chain at the addresses
below.

- Network: BNB Smart Chain testnet (chain 97), RPC `https://bsc-testnet-rpc.publicnode.com`.
- `SottoRFQ(cUSDCMock)`: `0x088a1c5d93a06fe43a28dfbf3b845d34e4a842d3` (deployment tx
  `0x126762481ec1557eeaef10b904b834039d4e292d27618de8152aa2ddb03a85f1`, gas 5,629,582; runtime
  17,714 B against the 24,576 B EIP-170 limit).
- `SottoEscrow` (created in the constructor): `0x6cE3f44522c5d0800ce3F209615ffb6Dab9c3dBE`
  (runtime 7,062 B).
- cUSDCMock (confidential settlement asset, ERC-7984): `0xbD875FBC6048461f703691793049Da082CeF9e78`.
- USDCMock (public faucet token behind it): `0xF468c93b4F9c5Fc72698d0674B7C5c61ceD124DC`.
- Live app: https://sotto-eight-iota.vercel.app

This is the hardened deployment of 2026-12-22. It replaces the earlier 2026-12-20 deployment after
an internal review found and fixed a score-overflow edge case (section 1).

## 1. Contract tests

`npm test` in `sotto-spike/`: **27 passing**.

| Suite                 | Tests | What it proves                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| --------------------- | ----: | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `test/FHECounter.ts`  |     3 | The FHEVM toolchain and mocks work.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `test/SottoRFQ.ts`    |    15 | Encrypted scoring, budget gate, argmin, ACL: owner, losing sellers and strangers are denied; only the winner index is made public; buyer and winning seller (and only they) can read the winning amount. Also: zero handles and empty input proofs revert; a zero-price bid and a delivery-time overflow bid (`60*45000 + 40*(2^61 - 67500) == 0 mod 2^64`) can never win; a zero-only auction resolves to `NO_WINNER`; weights above `MAX_WEIGHT` resolve to `NO_WINNER`; `finalizeReveal` reverts before `close`. |
| `test/SottoEscrow.ts` |     9 | Budget ciphertext identity between RFQ and escrow; operator approval required; permissionless attestation that cannot be replayed; underfunded buyer proven `Unfunded` with no bids, no close and no touch on other buyers' funds; forged cleartext and wrong handle rejected; atomic settlement (winner paid, buyer refunded encrypted change, escrow 0); NO_WINNER full refund; zero-bid `reclaimEmpty` rules; direct escrow calls rejected.                                                                      |

HCU measurements (mock, `FHEVM` gas estimator in the test plugin):

- `close()` with 6 bids (the cap): **11,004,256 HCU**, depth **2,114,000** (limits 20,000,000 /
  5,000,000).
- `finalizeReveal()` plus escrow settlement: **1,334,096 HCU**, depth **586,000**.

Type check: `npm run build:ts` clean. Lint: `npm run lint:ts` clean. Web: `npm run web:typecheck`
and `npm run web:build` clean.

### What the internal review fixed

- **Score overflow (high).** `deliveryDays` and the weights were unbounded `euint64` inputs, so a
  seller could choose `deliveryDays` such that `wPrice * price + wSpeed * days` wrapped modulo
  `2^64` to 0 and won at any price up to the budget. Fix: encrypted range checks (`MAX_WEIGHT =
10,000`, `MAX_PRICE = 1e15`, `MAX_DAYS = 36,500`, worst-case score `1.0000000365e19 < 2^64 - 1`)
  evaluated under FHE at creation and bid time; out-of-range inputs are stored but never
  eligible. Tests cover the exact overflow construction.
- **Free zero bid / empty proof (medium).** `FHE.fromExternal(0, "")` returns a plaintext zero, so
  a bid of `(0, 0)` could win for free. Fix: reject zero handles and empty proofs (`BadHandles`),
  and require `price >= 1` and `days >= 1` under encryption.
- **Escrow deposit ordering (low).** Deposit state is now written before the external token call
  (checks-effects-interactions), so a re-entrant deposit for the same RFQ sees `Pending`.
- **Range-check gas.** `createRfq` costs about 1.26M to 1.31M gas, a sealed `submitBid` about 690k
  to 705k, and a 6-bid `close()` 1,850,347 gas (all live below).

## 2. Live funded auctions on BSC testnet

RFQs #0, #1 and #2 used the real testnet relayer and KMS, the real cUSDCMock token, and the same
deployed `SottoRFQ` and `SottoEscrow`. The post-submission seller agent run (RFQ #18) used the same
deployment and token, plus the canonical ERC-8004 registries on BSC testnet. Raw logs:
`evidence/live/rfq0-deploy.log`, `evidence/live/rfq0-resume.log`, `evidence/live/rfq1-6bids.log`,
`evidence/nym/e2e-rfq.log`, `evidence/nym/agent-rfq.log` and `evidence/nym/agent-rfq.json`.

### RFQ #0: 3 bids

| Step                                                        | Tx                                                                   | Gas / result                                                      |
| ----------------------------------------------------------- | -------------------------------------------------------------------- | ----------------------------------------------------------------- |
| Deploy `SottoRFQ(cUSDCMock)` (embeds `SottoEscrow`)         | `0x126762481ec1557eeaef10b904b834039d4e292d27618de8152aa2ddb03a85f1` | 5,629,582                                                         |
| Buyer mints 41,900 USDCMock and shields to 45,000 cUSDCMock | `0xc06cae48...7b37`, `0x283cc61f...3e08`                             | 52,587; 6.2 s                                                     |
| Buyer `setOperator(escrow, uint48.max)`                     | `0x32f7e53c...ac37`                                                  | 51,234                                                            |
| Buyer `createRfq` (encrypted budget 45,000, weights 60/40)  | `0xe4322a632a06c51b441a196920c2e0d87fa6d7e6539120f172f8e15204708512` | 1,306,385; budget handle == escrow amount handle                  |
| KMS public-decrypts the **funding bit** only                | n/a                                                                  | 5.9 s, `true`                                                     |
| Owner (permissionless) `attestFunding()`                    | `0x552ead48210b015825041ee6e09df2058126d0aa525c91a395b881c526b8e89e` | 398,437, `RfqFunded`                                              |
| Seller A `submitBid` (42,000, 20 d)                         | `0xced99a4af67ec2a5dab248f6b995f64ebc31abd667d6213c7bddbb60712188f0` | 705,161                                                           |
| Seller B `submitBid` (44,000, 5 d)                          | `0xe1f13a26aa23e2c1381e35e54a6dd153e3985ee4b601a44b0ae9e5e9d37eb3e1` | 690,559                                                           |
| Seller C `submitBid` (40,000, 30 d)                         | `0xed22cbeba96356a8856003c132cc9e8d2c8c3bbeb3901a3b64dccd1d8b05ef6c` | 693,093                                                           |
| Owner (permissionless) `close()`                            | `0x8390235893b33b60e3584cd540a88b0620fca07c3c898dd1873e4c4b3766f144` | 1,046,546                                                         |
| KMS public-decrypts the **winner index** only               | n/a                                                                  | 11.2 s, index 2                                                   |
| Owner (permissionless) `finalizeReveal()`                   | `0x7adf1c08f4a7af52f95c403d20c2fa217665622861ccd356e450163cf24ec749` | 1,216,722; `RfqRevealed(C, 2)` + `WinnerPaid(C)`; deposit Settled |

Settlement: buyer 45,000 to 5,000 (45,000 escrowed, 5,000 change refunded); seller C 80,900 to
120,900; losing seller A balance handle `0x0`.

The RFQ #0 run was split across two invocations: the BNB seed RPC's DNS dropped while
`finalizeReveal` was being prepared, and `--resume 0` completed the reveal and all checks. Both
logs are saved.

### RFQ #1: 6 bids, the contract maximum

| Step                                                                | Tx                                                                                                                           | Gas / result                                                      |
| ------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| Buyer mints 40,000 USDCMock and shields (5,000 to 45,000 cUSDCMock) | `0x01489cba...6342`, `0xe5f05ebe...b052`                                                                                     | 52,587; 8.6 s                                                     |
| Buyer `setOperator(escrow, uint48.max)`                             | `0x4f53f4df...f403`                                                                                                          | 31,334                                                            |
| Buyer `createRfq`                                                   | `0x5c04fd781db9d33e7eca1bdb019162af164e2a971a0751676d430478d29d53fc`                                                         | 1,263,888; budget handle == escrow amount handle                  |
| KMS public-decrypts funding bit                                     | n/a                                                                                                                          | 3.4 s, `true`                                                     |
| Owner `attestFunding()`                                             | `0xd40d791fe88344909665fd333b57e3ac3d920c57510d233ae11db6d0b176ef33`                                                         | 398,473                                                           |
| Six sealed bids A to F                                              | `0xfa231307...2717`, `0xe1f97c69...3825`, `0x2bc8ca82...1949`, `0x24e6fc50...8579`, `0x20e7046e...4c6a`, `0x742cb9e2...a810` | 690,547 to 705,173 each                                           |
| Owner `close()`                                                     | `0x4c941b3e75401eaf7eb3f27ebb9ab8c24ee0ea286e7fa55082276147f5222ad2`                                                         | **1,850,347**                                                     |
| KMS public-decrypts winner index                                    | n/a                                                                                                                          | 18.8 s, index 2                                                   |
| Owner `finalizeReveal()` and settlement                             | `0xd7ff1ac71bbc23e1ae9707affae4fe5981a8bf0038732a1fb541aef990b4b876`                                                         | 1,216,722; `RfqRevealed(C, 2)` + `WinnerPaid(C)`; deposit Settled |

Bid scores (encrypted in the contract, plain here for the reader):
C 2,401,200; E 2,461,400; A 2,520,800; F 2,580,400; B 2,640,200; D 46,000 is over the 45,000
budget and excluded by the encrypted gate. C wins at 40,000.

Settlement: buyer 45,000 to 5,000; seller C 120,900 to 160,900 (received 40,000); losing seller A
balance handle `0x0`.

### RFQ #2: 3 bids, complete RFQ over the Nym mixnet (GATE D)

| Step                                                                | Tx                                                                   | Gas / result                                             |
| ------------------------------------------------------------------- | -------------------------------------------------------------------- | -------------------------------------------------------- |
| Buyer `createRfq` (encrypted budget 1,000 cUSDCMock, weights 60/40) | `0x2a1ab014ef74c60e4d1097938a794b1fb4386a667b1def900ef0c6a659f93836` | 1,263,900                                                |
| KMS public-decrypts funding bit                                     | n/a                                                                  | `true`                                                   |
| Owner `attestFunding()`                                             | `0x6da47b80a17e621bb523babad864763af78f3adc7e4e29117b9bb5e51a7c925b` | 398,497                                                  |
| Seller A `submitBid` (950, 20 d)                                    | `0x9bed486dbdd596e448f3305748e02c84b5c61cb7230d741b6a3e0069181dcdf5` | 705,161                                                  |
| Seller B `submitBid` (980, 5 d)                                     | `0xd6720f6a016cd7a40935229320820918a287c96588f3038e2370ebc2106d2e2e` | 690,567                                                  |
| Seller C `submitBid` (900, 30 d)                                    | `0x1d6994efa47f4335b592534658165913e3f65a0579f20dfc6c72fddf6e8f80f2` | 693,105                                                  |
| Owner `close()`                                                     | `0xcb32bc6010d005a856ca28a6bdeba819ed4687848129070578acb304d75c9946` | 1,046,558                                                |
| KMS public-decrypts winner index                                    | n/a                                                                  | index 2 (seller C)                                       |
| Owner `finalizeReveal()`                                            | `0x6428f6ca717566e3150b0b4a54d75ee6e28063198ceb483728b1cddd6b06f90f` | 1,216,722; `RfqRevealed` + `WinnerPaid`; deposit Settled |

Settlement: buyer 5,000 to 4,100 (paid 900); winner 160,900 to 161,800; losing seller A balance
handle `0x0`. 223 mixnet fetch calls, 0 bypasses, 13 of 13 checks `[ok]`, seven live
`NOT_ENTITLED` denials. Full evidence: `evidence/nym/e2e-rfq.json`, `e2e-rfq.log`,
`e2e-rfq-run.log`, ROUTING.md section 7.

### RFQ #18: seller agent over the Nym mixnet (post-submission, 2026-12-28)

Post-submission enhancement, separate from the submitted RFQ #0 to #2 evidence. All transactions
below succeeded (`status=success`) and were independently re-read on 2026-12-28 through
`https://bsc-testnet.bnbchain.org` (block 151179772), because `bsc-testnet-rpc.publicnode.com` no
longer served the two earlier registration receipts. They were re-checked again on 2026-12-29:
all 12 receipts still read `status=success` at block 151304413 on `bsc-testnet.bnbchain.org`, and
the current state reads matched at block 151304631 on `bsc-testnet-rpc.publicnode.com`. Evidence:
`evidence/nym/agent-rfq.json` and `evidence/nym/agent-rfq.log`.

| Step                                                  | Tx                                                                   | Gas / result                                                                                                |
| ----------------------------------------------------- | -------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| Register agent identity (direct-RPC CLI, once)        | `0x1fbfd79b63a21f927045c449d4ae91bbe149905ce53c029b3579b8231810faa3` | 661,318; block 151152962; agentId 3469, owner and agent wallet `0xFfc1cA8576f957db64702A1471A8fc093409b11c` |
| `setAgentURI` (direct-RPC CLI, once)                  | `0x20a1331e8418b0d4792c7c9f60f96dab6444edbc1f215493ba8e5586c3a090ae` | 203,430; block 151152984; registration names agentId 3469 and the registry                                  |
| Buyer `createRfq` (budget 1,000 cUSDC, weights 60/40) | `0x15e8dc2e542208579e9107e6bd8a30a0b84d7f0d43595037c4754b65b2df7adc` | 1,263,888; block 151177854; RFQ #18                                                                         |
| KMS public-decrypts the funding bit                   | n/a                                                                  | `true` at +194.4 s                                                                                          |
| Owner `attestFunding`                                 | `0xbe9c2ba9085fba1973e05eba6490f4aa036a339fdff10b2c3a1e65faef013151` | 398,473; block 151177891                                                                                    |
| Scripted seller A `submitBid` (950, 20 d)             | `0x657107ce1d218983927a04f294954b519f0be86b216b4a4f9a5f417915367b00` | 705,173; block 151177905                                                                                    |
| Scripted seller B `submitBid` (980, 5 d)              | `0x47e5bf2ed0819b6ae6933d4ce18b55163f5628ce1fbfcaf83bd71453546e1885` | 690,571; block 151177916                                                                                    |
| Seller agent `submitBid` (797 cUSDC, 18 d)            | `0xebadf8ab89c49998a2f3b348fd7e445ff17135cd2150a699592d8df2242a96c2` | 693,081; block 151178047; index 2                                                                           |
| Owner `close`                                         | `0xe71c0a52abbbc6b6cd07e3394bdaa81c77dbce18b45fdc5d6532c0dc062228a8` | 1,046,558; block 151179181                                                                                  |
| KMS public-decrypts the winner index                  | n/a                                                                  | index 2 at +800.9 s                                                                                         |
| Owner `finalizeReveal`                                | `0xa556c2fc574da075bc9a8fb3ea82d093094b798cd5c1e40c35e27b02855043f6` | 1,242,099; block 151179235; agent paid 797, buyer refunded 203; deposit Settled (state 4)                   |
| Buyer `giveFeedback` (ERC-8004)                       | `0x52b0df8fd9767b171717182b3abe4daaf6d00559757c369460e2e9ceba7897c0` | 221,174; block 151179406; feedback index 1                                                                  |
| Agent `setOperator` (wrapper)                         | `0xa18c539061b5f4b7e9f852081d1f7bc2a68d75e94d9238e305b55c7285df58ea` | 51,234; block 151179431                                                                                     |
| Agent `unwrap` request                                | `0x5c39a3937e90ea9f09ec62d64306974ed77bcc4f5f67e4406fa30f18b6030e01` | 598,533; block 151179485; 797 cUSDCMock to 797 USDCMock                                                     |

Result: **PASS**, 23 of 23 checks, 299 mixnet fetch calls, 0 bypasses, 0 app sockets, 955.4 s total
including the 600 s bid window. The agent priced from the private model at 797 cUSDC / 18 days
(score 47,820,000,720) against scripted rivals A (score 57,000,000,800) and B (58,800,000,200).
Buyer cUSDCMock 1,506 to 709; agent cUSDCMock 0 to 797, then 0 after withdrawal; agent public
USDCMock 0 to 797. The unwrap settled in one transaction; the SDK's follow-up `finalizeUnwrap`
reverted with "The unwrap request is already finalized; the funds were delivered.", which
`withdrawProceeds` treats as success only after confirming the public USDCMock balance rose by 797,
so `finalizeTxHash` is null and `recoveredFrom` records the message.

Independent read-only chain check (`https://bsc-testnet.bnbchain.org`, block 151179772): RFQ #18
`getRfq` has `winnerIndex=2`, `winner=0xFfc1...b11c`, `closed=true`, `revealed=true`, `funding=1`,
`bidCount=3`; `getBid(18, 2)` is the agent; ERC-8004 `ownerOf(3469)` and `getAgentWallet(3469)` are
the agent wallet; `tokenURI(3469)` decodes to the registration naming agentId 3469 and the canonical
registry; `getClients(3469)` is `[buyer]`; `getLastIndex(3469, buyer)` is 1; `getSummary(3469,
[ buyer ], "sotto-rfq", "")` is 100 with 0 decimals; `readFeedback` returns 100, 0, `sotto-rfq`,
`won`, not revoked; public USDCMock balance is 797. All 12 receipts are `status=success`; logs have
no price or amount in the feedback JSON.

Privacy: ACL ALLOW on the winning price for buyer and agent only; DENY for owner, seller A and
seller B; DENY for the agent on losing bid index 0 and on the budget; DENY for the buyer and owner
on the agent's cUSDCMock balance handle. All 6 live attempts returned `NOT_ENTITLED`. The agent's
self-feedback simulation reverted "Self-feedback not allowed", so the buyer wallet recorded the
deal. Before withdrawal (log +873.9 s), the deal volume was held in the agent-only cUSDCMock
balance handle `0x45b900529823b7cad2ea83d2eab43bd394d2078145ff00000000000000610500`; the feedback
file says the volume is not disclosed. Withdrawal then reduced the confidential balance to 0
(current handle `0x4612997e5b9fa81d67bef10f88887a6ef68381707bff00000000000000610500`, read on
2026-12-29) and made the 797 public on USDCMock from the unwrap transaction on. Earlier test
history (old identity agentId 3464, RFQs #14 and #15, and abandoned RFQ #16) is not part of this
evidence.

### Live blindness: ACL view plus real relayer denials

| Check                                      | RFQ #0              | RFQ #1              | RFQ #2 (over mixnet) |
| ------------------------------------------ | ------------------- | ------------------- | -------------------- |
| Winning amount readable by buyer           | ALLOW, 40,000       | ALLOW, 40,000       | ALLOW, 900           |
| Winning amount readable by winning seller  | ALLOW, 40,000       | ALLOW, 40,000       | ALLOW, 900           |
| Winning amount readable by owner           | DENY `NOT_ENTITLED` | DENY `NOT_ENTITLED` | DENY `NOT_ENTITLED`  |
| Winning amount readable by losing seller A | DENY `NOT_ENTITLED` | DENY `NOT_ENTITLED` | DENY `NOT_ENTITLED`  |
| Winning amount readable by losing seller B | n/a                 | n/a                 | DENY `NOT_ENTITLED`  |
| Losing bid (index 0) readable by buyer     | DENY `NOT_ENTITLED` | DENY `NOT_ENTITLED` | DENY `NOT_ENTITLED`  |
| Losing bid (index 0) readable by owner     | DENY `NOT_ENTITLED` | DENY `NOT_ENTITLED` | DENY `NOT_ENTITLED`  |
| Losing bid (index 0) readable by winner C  | DENY `NOT_ENTITLED` | DENY `NOT_ENTITLED` | DENY `NOT_ENTITLED`  |
| Budget readable by owner                   | n/a                 | DENY `NOT_ENTITLED` | DENY `NOT_ENTITLED`  |

Across the live auctions, the only values ever public-decrypted were one funding bit per RFQ and
one winner index per RFQ.

## 3. Web app

- Deployed at https://sotto-eight-iota.vercel.app (Vercel, Next.js 16.5.3, React 19.3.1, viem
  2.55.19, `@zama-fhe/sdk` 3.9.2).
- Build: `next build` clean, routes `/`, `/buyer`, `/seller`, `/observer`, `/rfq/[id]`,
  `/api/rpc`, `/api/sepolia`.
- Headers: `Cross-Origin-Opener-Policy: same-origin`, `Cross-Origin-Embedder-Policy:
require-corp`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy:
strict-origin-when-cross-origin`, `Permissions-Policy` and a `frame-ancestors 'none'` CSP verified on
  the deployment; `X-Powered-By` is absent.
- Read-only RPC proxies: `/api/rpc` (BSC) and `/api/sepolia` (FHE key check) accept a read-method
  allowlist, reject batches, read the request as a stream and cancel above 32 KiB, cap upstream
  responses at 1 MiB, cap `eth_getLogs` at a 2,000-block range, retry once, and apply a bounded
  per-client rate limit keyed on headers written by the hosting platform.
- Browser verification (in-app Chromium against the deployed URL): `/`, `/observer` and `/rfq/1`
  render live chain data with zero console errors; the ACL truth table fits the column without
  horizontal scrolling.
- Internal review fixes: per-RFQ remount so decrypted values never leak across RFQs; no-winner copy
  distinguishes zero-bid reclaims from over-budget auctions; the hero response panel is labelled
  as an illustration; buyer flow reads the new id from the `RfqCreated` event, surfaces attestation
  errors, never reports a failed balance decrypt as zero; separate busy states for transactions
  and decryptions; wallet listeners detach on disconnect; input bounds match the contract; ACL
  table compacted; header made opaque.
- Timing and gas fixes (2026-12-25, from the first live wallet run): buyer flow encrypts first,
  reads a fresh block, and sets `deadline = block.timestamp + window + 60 s`, so wallet
  confirmation is not taken out of the window (29 s were lost in RFQ #10). The minimum bidding
  window is 5 minutes; the 1-minute and 3-minute options were removed after live runs. Writes
  propose the node gas price of 0.1 gwei instead of MetaMask's 1 gwei default (verified on chain:
  a 21,000 gas transfer paid 0.1 gwei; the same RFQ #10 costs 0.00037 tBNB for the buyer and
  0.00007 tBNB per bid). A reverted transaction is replayed with `eth_call` at the previous block
  and its custom error is decoded (`DeadlinePassed`, `DeadlineNotReached`, `AlreadyBid`, etc.).
- Wallet-connected run (2026-12-25, RFQ #10, `evidence/live/gatec-2026-12-25/`): the owner wallet
  created RFQ #10 (budget 1,000, weights 60/40, 3-minute window), attested funding, two sellers
  bid through MetaMask (`0xBe48...C9a6` at 07:06:29 and `0xb36C...b477` at 07:07:11), `close()`
  ran at 07:08:25 and `finalizeReveal` at 07:08:52, settling bid #0 as winner. The third seller's
  bid was mined after the 07:07:48 deadline and reverted. The recording and four stills are in
  that folder.
- Wallet-connected run (2026-12-26, RFQ #11, `evidence/live/gatec-2026-12-26/`): with the
  5-minute window, 60 s buffer and 0.1 gwei proposal live, buyer `0x65D3...F227` (owner wallet)
  created RFQ #11 at 11:00:02 UTC (budget 1,000, weights 60/40) and attested funding at 11:00:30.
  The deadline was 11:05:34 (5 min 32 s after mining; 28 s of the 60 s buffer was spent before
  mining). Three sellers bid through MetaMask inside the window: `0xBe48...C9a6` (950, 20 days)
  at 11:01:39, `0xb36C...b477` (980, 5 days) at 11:02:44 and `0xE609...CDD4` (900, 30 days) at
  11:03:48. `close()` ran at 11:06:14 and `finalizeReveal` at 11:06:49; the KMS public decrypt
  returned winner index 2 and bid #2 (`0xE609...CDD4`) was paid from escrow. Buyer gas at
  0.1 gwei was 0.0003951078 tBNB (3,951,078 gas). The main recording and six stills are in that
  folder. The main recording shows the three sealed bids, close, reveal and settlement, but no
  DECRYPT button was clicked; the operator was the owner, and active work was not measured
  (wall clock create to settlement 6 min 47 s, including 1 min 46 s waiting after the last bid).
  Two follow-up owner clips in the same folder (pre-fix build) show the decrypt clicks: clip 1
  (`Screen Recording 2026-12-26 123148.mp4`, 67.3 s) has buyer DECRYPT clicks returning
  1,000 cUSDC, 60 / 40 and 900 cUSDC; clip 2 (`Screen Recording 2026-12-26 123454.mp4`,
  121.1 s) has losing seller #0 decrypting their own bid (950 cUSDC / 20 days) and then getting
  `NOT_ENTITLED` on the winning amount. Clip 2 also exposed a wallet-switch display bug: the
  previous wallet's plaintext and refusal banner stayed visible under the next account (seller
  #1, winner and buyer views after the switch are stale state, not fresh decrypts); no
  wrong-wallet decrypt succeeded and no ACL was bypassed. `web/src/components/RfqDetail.tsx`
  now scopes private-view state to the connected account, drops late async results on account
  change and only offers `Try a losing bid` for another seller's losing bid; production probe
  `prod-decrypt-fix-2026-12-26.log` shows the new chunk
  `/_next/static/immutable/chunks/1038fxnr7jv57.js`. A read-only post-settlement relayer check
  (`scripts/verify-settled-rfq.mjs 11 --expect-file
evidence/live/gatec-2026-12-26/rfq11-expected.json --save`, block 150721174) confirmed the
  ACL table, public winner index 2, buyer decryption of budget/weights/winning price and 49 of
  49 live relayer checks; losing bid handles and non-party keys were denied `NOT_ENTITLED`.
  Bidder own-bid decryptions were skipped because those keys are not in the workspace.
- Wallet-connected run (2026-12-26, RFQ #12, `evidence/live/gatec-2026-12-26-rfq12/`): first full
  run on the deployed build containing the `RfqDetail.tsx` account-scoped private-view fix. The
  owner rotated roles: a fresh buyer `0xb36C...b477` created RFQ #12 at 13:20:27 UTC (budget 1,000
  cUSDCMock, weights 60/40, 5-minute window) and attested funding at 13:21:17. Sellers
  `0xBe48...C9a6` (950, 20 days) at 13:22:37, `0xe609...CDD4` (980, 5 days) at 13:23:53 and
  `0x65D3...F227` (900, 30 days; the owner wallet, which is also the SottoRFQ owner) at 13:25:03
  bid inside the window. `close()` landed at 13:27:59 and `finalizeReveal()` at 13:28:31 (both sent
  from the permissionless seller B wallet): KMS public decrypt returned winner index 2, bid #2 was
  paid from escrow and the deposit is Settled. On camera, seller A's own-bid DECRYPT returned
  950 cUSDC / 20 days, seller B's returned 980 cUSDC / 5 days, seller C's returned 900 cUSDC / 30
  days and the winner's `YOU WON: AMOUNT PAID TO YOU` returned 900 cUSDC. Two wallet switches with
  plaintext on screen (seller A to seller B; losing seller B to winner) showed only the new
  account's ciphertext handles and fresh DECRYPT buttons, with no stale plaintext and no
  `NOT_ENTITLED` banner. The buyer's DECRYPT buttons were visible but not clicked. Losing seller B
  was shown the `WINNING AMOUNT` probe and the cursor moved over `TRY TO DECRYPT IT ANYWAY` around
  video t 643 to 644, but no click registered and no refusal banner appeared; a post-fix refusal
  click is still not on camera. Read-only post-settlement relayer check (`scripts/verify-settled-rfq.mjs
12 --expect-file evidence/live/gatec-2026-12-26-rfq12/rfq12-expected.json --save`, block
  150739294): public winner index 2, ACL table, and 46 of 46 live relayer checks. The owner key
  (bidder #2/winner) decrypts its own price handle to 900,000,000 raw units (900 cUSDCMock), its
  own delivery days to 30 and `winnerPriceHandle` to 900,000,000 raw units; it is denied
  `NOT_ENTITLED` on the budget handle and the other two bids, and every non-party key is denied on
  the budget, `winnerPriceHandle` and all three bid price handles. Buyer `0xb36C...b477` and
  bidders #0/#1 keys are not in the workspace, so their replays were skipped (on-chain ACL rows
  show the expected allowances; own-bid decrypts for #0 and #1 appear in the recording). Video
  times and chain UTC times diverge by about 40 s after the deadline (likely a recorder pause or
  capture gap, not proven); active work was not measured, and the operator was the owner.
- Wallet-connected run (2026-12-27, RFQ #13, `evidence/live/gatec-2026-12-27-rfq13/`): first
  run whose buyer `0x298378cec837ED7cfE489d40ACc4651FdE1e465f` is not in the workspace and
  appears on chain only in the create and fund transactions. The owner reported creating the RFQ
  from a phone; the recording is a desktop capture (`1420x962`, 422.4 s) that starts after
  creation, so the mobile creation is not on camera. The owner entered all four bids through
  seller wallets on that desktop and performed close and reveal. Chain times (UTC):
  `RfqCreated` 07:37:49, `RfqFunded` 07:38:22, bids #0 to #3 at 07:39:21 (`0xBe48...C9a6`,
  950 cUSDC / 20 days), 07:40:26 (`0xb36C...b477`, 980 / 5), 07:41:32 (`0xe609...cdd4`,
  900 / 30, winner) and 07:42:36 (`0x65D3...F227`, 920 / 13, owner key), deadline 07:43:35,
  `RfqClosed` 07:44:01, `RfqRevealed` 07:44:34 with winner index 2 and bid #2 paid from escrow.
  On camera: the funding-bit attestation; each bid form and submitted tx hash; own-bid DECRYPT
  for owner / bidder #3 returning 920 cUSDC and 13 days; `DEADLINE REACHED`; close; KMS
  verification; at video t about 360 the reveal button returns and by t about 361 the page
  shows `SETTLED, WINNER PAID` (the 1 fps review does not show whether KMS was retried or
  completed on the next poll); a post-fix refusal click on the winning amount from the owner /
  losing-bidder #3 wallet shows `The on-chain ACL does not allow this wallet to decrypt that
value (NOT_ENTITLED).`; the settled ACL table and ledger. Budget 1000 and weights 60/40 are
  not on this desktop recording; they and the 900 cUSDC winning amount appear on camera in the
  later phone recording (below) and are recorded in `rfq13-expected.json`. No buyer,
  winning-seller or bidder #0 decrypt click appears in this desktop recording; those keys are
  not in the workspace. Video time runs up to about 35 s ahead of chain UTC across the bids and
  re-aligns at deadline and settlement (cause not proven); video seconds and chain UTC are
  reported separately.
  Read-only post-settlement relayer check (`scripts/verify-settled-rfq.mjs 13 --expect-file
evidence/live/gatec-2026-12-27-rfq13/rfq13-expected.json --save --save-dir
evidence/live/gatec-2026-12-27-rfq13`): first run at 08:45:56Z (block 150888848), re-run at
  18:07:29Z (block 150963572) after the expectation file was updated; both gave public winner
  index 2, the expected ACL table and 55 of 55 live relayer checks. The owner / bidder #3 key
  decrypts own price (920,000,000 raw units) and days (13) and is denied on the budget,
  `winnerPriceHandle` and bids #0-#2; non-party keys are denied on the budget,
  `winnerPriceHandle` and all four bids. Buyer and bidders #0/#1/#2 replays were skipped (keys
  not in workspace). Mobile layout bug
  (ledger table clipped inside a scroller, bid cards overflowing the detail page, translucent
  and wrapping header, ACL table cut off) was fixed in `web/` and deployed
  (`dpl_7UrFg3RUmrYxwmto3jZjfdiU6sXD`, alias https://sotto-eight-iota.vercel.app); verified in
  headless Edge device emulation at 390x844 and 360x780, before and after, local and
  production, with 0 overflowing elements and identical local/production PNG hashes at the same
  scroll offsets (`mobile-fix/measurements.json`, `prod-mobile-fix-2026-12-27.log`). The owner
  then supplied a 62.1 s portrait phone recording (592x1280, SHA-256 `a932ddbb...ce1a0b7`,
  `mobile-recording/`), captured about 16 minutes after the deploy: it shows the fixed mobile
  layout on a phone (stacked ledger and ACL cards, one-line nav, solid header, stacked bid
  rows) and the connected buyer wallet `0x2983...465f` changing the budget, weights and
  winning amount from DECRYPT to a spinner to `DECRYPTED BY YOU` (1,000 cUSDC, 60 / 40,
  900 cUSDC), with handles matching the read-only check log. It was supplied by the owner, draws no
  touch indicator, has the buyer wallet already connected when the browser appears, and is a
  read-only post-settlement session about 9 hours after settlement. Mobile creation and the
  identity behind the buyer wallet are attested by the owner and reported fact-checked by
  others (see section 5), not shown on video.
- Relayer hardening (2026-12-26, deployed): `relayerTransientFailure` / `errorMessage` in
  `web/src/lib/format.ts` surface a plain testnet-relayer-unavailable message for dropped
  relayer fetches, 429/5xx relayer responses and unparseable edge responses; `withRelayerRetry`
  in `web/src/lib/rfq.ts` retries `sdk.encrypt`, `decryptValues` and `decryptPublicValues`
  twice more (1.5 s and 4 s) only on transient errors. Production chunk
  `/_next/static/immutable/chunks/32_loizcjyfln.js` served the new message
  (`evidence/live/gatec-2026-12-26/prod-relayer-msg-2026-12-26.log`).
- Pre-submission internal review and web hardening (2026-12-27, deployed): Vercel production deployment
  `dpl_5nZwxdmCwxytu2gyY28Pfhkz5Dsm` (READY, alias https://sotto-eight-iota.vercel.app) serves the
  RPC proxy and header fixes described above. Local checks: 21 of 21 pass
  (`evidence/audit-2026-12-27/local-hardening-check.txt`). Live checks: 18 of 18 summary checks
  pass (`evidence/audit-2026-12-27/prod-verify-after.txt`); all seven pages return 200 with the new
  headers and no `X-Powered-By`; 20 of 20 referenced chunks load; the served CSS chunk is still
  `40aq0rmm1lcb0.css` (43,413 B, `attr(data-label)` twice, `#070708` nine times, no
  `backdrop-filter`); 19 JS chunks (1,012,238 B) contain no private key, no JWT-shaped string, no
  `sourceMappingURL` and no env secret value; both `.map` probes return 403; live proxy checks match
  local results (`eth_chainId` `0x61`, `eth_sendRawTransaction` and `eth_getProof` 403, wide
  `eth_getLogs` 400, 40 KiB body 413, Sepolia `eth_chainId` `0xaa36a7`). The same run recorded
  that an earlier rapid probe of the pre-hardening deployment triggered Vercel's Attack Challenge
  Mode; the challenge had cleared before this run and no challenge responses appear in it. The
  review verdict and accepted risks are in [AUDIT.md](AUDIT.md) and
  `evidence/audit-2026-12-27/README.md`.
- Not verified by an agent: wallet-connected click paths and the stranger walkthrough (GATE C:
  under 90 seconds of active work, excluding the programmed deadline wait; minimum bidding window
  5 minutes). The agent harness has no EIP-1193 wallet; the wallet runs above were performed by
  the owner. The same SDK calls those buttons wrap are exercised live by
  `scripts/sotto-testnet.mjs`, `scripts/nym/rfq-e2e.mjs` and `scripts/verify-settled-rfq.mjs`.

## 4. Nym mixnet

All raw output is in `evidence/nym/` and the analysis is in [ROUTING.md](ROUTING.md).

| Claim                                                                                 | Evidence                                                                                                                                                                                                                                                                                                           |
| ------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Every app-phase request rides the tunnel                                              | Flow inventory in ROUTING.md section 2; detector summary in the latency and GATE D runs. Hosts: BSC testnet RPC, Sepolia RPC (the SDK's `KMSGeneration` key check), the Zama relayer and the Zama key bucket.                                                                                                      |
| The bypass detector catches a deliberate clearnet leak                                | `node --test scripts/nym/bypass.test.mjs`: 5 of 5 pass offline, including a direct loopback TCP connection during the app phase that throws `BypassDetectedError`.                                                                                                                                                 |
| The app-phase global fetch guard fails closed                                         | `bypass.test.mjs` exercises `createGuardFetch` directly: a non-allowlisted host throws `ClearnetBlockedError`, is recorded in `blocked`, and never reaches the tunnel fetch; a `data:` probe goes to the real fetch.                                                                                               |
| A live mixnet smoke test stays clean                                                  | `evidence/nym/mixnet-test.log`: 1 of 1 pass, tunnel setup 11.8 s, 3 mixnet calls, 0 bypasses.                                                                                                                                                                                                                      |
| Ranged FHE key and CRS fetch is byte-exact and cached                                 | `node --test scripts/nym/fhe-key.test.mjs`: 2 of 2 pass.                                                                                                                                                                                                                                                           |
| Source IP changes through the mixnet                                                  | `evidence/nym/ip-diff.txt`: direct `102.91.4.240`, mixnet exit `89.36.161.169`.                                                                                                                                                                                                                                    |
| Latency of real flows, direct vs mixnet, 5 runs each                                  | `evidence/nym/latency.json` + `latency.md`, ROUTING.md section 5: medians `rpc-read` 245 to 1,029 ms, `relayer-decrypt` 3,461 to 5,131 ms, `tx-submit` 1,227 to 1,883 ms; 0 bypasses.                                                                                                                              |
| Cold FHE key and CRS fetch over the mixnet                                            | `evidence/nym/fhe-key-cold.log` and ROUTING.md section 6: 956.9 s total, cached afterwards.                                                                                                                                                                                                                        |
| A complete funded RFQ runs over the mixnet (GATE D)                                   | PASS on RFQ #2 (`evidence/nym/e2e-rfq.log`, `e2e-rfq.json`, ROUTING.md section 7): 223 mixnet calls, 0 bypasses, 13 of 13 checks `[ok]`, 508.4 s including the 210 s bid window, 7 live `NOT_ENTITLED` denials.                                                                                                    |
| A seller agent bids, records feedback and withdraws over the mixnet (post-submission) | PASS on RFQ #18 (`evidence/nym/agent-rfq.log`, `agent-rfq.json`, ROUTING.md section 7b): agentId 3469 wins at 797 cUSDC / 18 days, buyer feedback 100 (deal count 0 to 1), 797 withdrawn to public USDCMock; 299 mixnet calls, 0 bypasses, 0 app sockets, 23 of 23 checks, 6 live `NOT_ENTITLED` denials, 955.4 s. |
| The mixnet client survives a stalled request without falling back to clearnet         | `createResilientFetch` in `scripts/nym/transport.mjs`: 40 s bounded attempts, 3 tries through `mixFetch` only, duplicate raw-tx broadcasts mapped to their own hash; a bare "nonce too low" is not treated as success. Added after the first GATE D attempt died on one unanswered viem request.                   |
| Refused non-allowlisted calls are recorded                                            | GATE D logged 3 refusals from the Nym client's background node-set refresh to `validator.nymtech.net`; the guard threw before any I/O, 0 bypasses, and the run passed.                                                                                                                                             |

## 5. Evidence status and remaining limits

- GATE C: a stranger completing buyer, three bids, close and decrypt in under 90 seconds of active
  work, excluding the programmed deadline wait (minimum window 5 minutes), on the deployed app.
  **Owner attestation (2026-12-27):** the owner states that the RFQ #13 flow worked end to end,
  that no video of the mobile creation is needed, that the buyer is an independent party, and
  that the owner and others fact-checked the items not shown on camera: mobile creation on a
  phone, buyer independence, the seller-side decrypt and refusal steps, the end-to-end run, and
  active-work timing.
  RFQ #10 (2026-12-25) covers create, attest, two bids, close, reveal and settlement through
  MetaMask. RFQ #11 (2026-12-26) covers create, attest, three bids inside the 5-minute window,
  close, KMS reveal and settlement through MetaMask, plus a read-only post-settlement relayer check (ACL
  table, public winner index, 49 of 49 relayer checks). Follow-up owner clips show buyer DECRYPT
  clicks returning 1,000 cUSDC, 60 / 40 and 900 cUSDC (clip 1) and losing seller #0 decrypting
  their own bid (950 cUSDC / 20 days) then getting `NOT_ENTITLED` on the winning amount
  (clip 2). Both clips predate the wallet-switch state fix, and clip 2's views after switching
  wallets are stale plaintext/banner from earlier wallets (not fresh decrypts; no wrong-wallet
  decrypt succeeded). RFQ #12 (2026-12-26, post-fix build) shows on-camera own-bid DECRYPT clicks
  for sellers A, B and C/winner and the winner payout, and clean private-view resets on the
  observed wallet switches, plus read-only relayer check 46 of 46 checks. RFQ #13 (2026-12-27) adds an
  external buyer wallet `0x2983...465f` that only signed the create and fund transactions, a
  post-fix on-camera `NOT_ENTITLED` refusal click on the winning amount from the owner /
  losing-bidder #3 wallet, and a read-only relayer check of 55 of 55 checks; the mobile layout fix was
  verified in device emulation at 390 and 360 px against local and production builds. The
  owner-supplied phone recording of the fixed production build (592x1280, `mobile-recording/`)
  shows the mobile layout on a portrait phone and the connected buyer wallet `0x2983...465f`
  decrypting RFQ #13 budget `1,000 cUSDC`, weights `60 / 40` and winning amount `900 cUSDC`
  (post-settlement, about 9 hours after settlement).
  On camera: the desktop and phone items above. On chain: buyer wallet external to the
  workspace with buyer-signed create and fund txs; four bids mined before the deadline; winner
  index 2; settled ACL table; 55 of 55 relayer checks. Attested (owner; owner reports
  fact-checked by others), not on camera: mobile creation of RFQ #13 on a phone; buyer
  independence; winning-seller post-settlement decrypt; a non-owner operator running buyer and
  seller steps end to end; active-work timing under 90 seconds (RFQ #13 chain
  create-to-settlement was 6 min 45 s including about 59 s deadline wait, which is not an
  active-work measurement by itself).
- Seller agent demo (post-submission, RFQ #18): no delivery or fulfilment step; the agent prices
  against its own stated assumptions because the buyer's weights and budget are encrypted; the
  example cost model is public in the repo (real use should keep it private); ERC-8004 support is
  an adapter stub and the buyer wallet records feedback, the agent cannot rate itself; withdrawing
  to public USDCMock makes the amount public; registration of agentId 3469 was a one-time
  direct-RPC CLI step before the mixnet demo, which reused it; earlier test history (agentId 3464,
  RFQs #14 and #15, abandoned RFQ #16) is not evidence; this is one passing run, and public mixnet
  setup was flaky before it (supervisor retries).
- Mainnet deployment and an external audit.
- The browser app routing through the mixnet (the Node reference client is the tested path).

## 6. Leak Lens and the live judge check

- **Leak Lens:** the same three-bid auction (budget 45,000; weights 60/40; bids 42,000/20d,
  44,000/5d, 40,000/30d) ran on the deliberately public `NaiveRFQ` baseline at
  `0x7c04c529d9b1dc1c338320ae05afac0b0bb7ef4e` (deploy tx
  `0xe0b8cc0ee31d6e8b411a8306d736347f633dfb72378a00c29290231aeb08bde6`) and on Sotto RFQ #0.
  From the baseline logs alone, `npm run leak-lens` reconstructs **9 of 9** secret values
  (budget, both weights, three prices, three delivery times). From Sotto public state it
  reconstructs **0 of 9**. Full output: `evidence/leak-lens/report.md` and `comparison.json`.
- **Live judge check:** `npm run judge` reads the hardened deployment through public RPC with no
  wallet and passes **50 of 50** checks: contract pair, RFQ #0 to #2 settled, budget handle equals
  escrow deposit handle, owner blind to the budget and all six bids, buyer and winner limited to
  their allowed reads, stranger blind, artifact sizes under EIP-170.
