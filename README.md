# Sotto

[![CI](https://github.com/topmember-build/sotto/actions/workflows/main.yml/badge.svg)](https://github.com/topmember-build/sotto/actions/workflows/main.yml)
![tests](https://img.shields.io/badge/tests-27%20passing-2FA46A)
![judge regression](https://img.shields.io/badge/judge%20regression-50%20of%2050-5BA4FF)
![network](https://img.shields.io/badge/network-BSC%20testnet-FFCC33)
![license](https://img.shields.io/badge/license-BSD--3--Clause--Clear-black)

**Name your price. Not your limit.**

**Confidential sealed-bid procurement on BNB Chain testnet.** A buyer posts a job with an
encrypted budget and encrypted scoring weights. Sellers submit encrypted prices and delivery
times. Zama FHEVM scores every bid, enforces the budget and picks the winner without decrypting
any bid. Losing bids are never decryptable, by anyone. A Nym mixnet reference client hides who
sent which request.

**Losing bids are never decryptable. Not by the buyer. Not by the platform. Not by the contract
owner.**

**[3-min demo](https://youtu.be/6-cGQztGGwk) · [Live app](https://sotto-eight-iota.vercel.app) · [Code](https://github.com/topmember-build/sotto) · [X post](https://x.com/0x_valid/status/2137490171947844024) · [Nym routing report](ROUTING.md) · [Limits](LIMITATIONS.md)**

**Leak Lens:** run the same three-bid auction on a deliberately public baseline and on Sotto. The
baseline's logs leak **9 of 9** secret values. Sotto's public state gives up **0 of 9**.
[See the comparison](https://sotto-eight-iota.vercel.app/leak) · [Evidence](evidence/leak-lens/report.md).

**Status and limits, read this first:**

- BSC testnet only, mock settlement asset (`cUSDCMock`), no external audit. Correct execution also
  depends on Zama's KMS, relayer and coprocessor.
- The hosted browser app does not use the Nym mixnet; it reads chain state through clearnet RPC
  proxies. The mixnet guarantee is made by the Node reference client in `scripts/nym/`.
- Six bids per RFQ, one bid per wallet, no seller stake. There is no delivery proof or dispute step:
  settlement pays the winner when the result is revealed.
- Addresses, timing and bid count are public on-chain. Sotto hides what was bid, not who bid.

## Disclosure matrix

| Value             | Buyer | Winning seller | Losing seller | Owner / platform | Public chain |
| ----------------- | ----- | -------------- | ------------- | ---------------- | ------------ |
| Budget            | yes   | no             | no            | no               | no           |
| Weights           | yes   | no             | no            | no               | no           |
| Own bid           | -     | yes            | yes           | no               | no           |
| Competing bids    | no    | no             | no            | no               | no           |
| Winner identity   | yes   | yes            | yes           | yes              | yes          |
| Settlement amount | yes   | yes            | no            | no               | no           |
| Funding bit       | yes   | yes            | yes           | yes              | yes          |

**Why FHE is load-bearing:** commit-reveal reveals every bid at the end; a mixer or private RPC
hides the messenger but not the numbers; a TEE brings back a trusted operator; ZK proves
statements about your own secret, not joint computation over other people's secrets. FHE is the
only primitive here that gives a public computation over mutually secret inputs with no trusted
operator running the auction. **Why BNB Chain:** a 6-bid encrypted auction fits the 20M HCU
transaction limit (11.0M measured), and BSC's sub-cent fees make the encrypted loop practical for
small deals.

## Judge path

No wallet is needed for steps 1, 2 and 4. Step 3 needs a wallet signature, not funds.

| Time       | What to do                                                                              | Where                                        | What you should see                                                                                                                                                       |
| ---------- | --------------------------------------------------------------------------------------- | -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 15 s       | See what a public auction leaks. No wallet.                                             | https://sotto-eight-iota.vercel.app/leak     | The deliberately public baseline's logs reconstruct budget, weights and every bid; Sotto's public state gives 0 of 9.                                                     |
| 20 s       | Open the public ledger. No wallet.                                                      | https://sotto-eight-iota.vercel.app/observer | Every live RFQ with its sealed budget handle, public funding bit, state and winner. The count is live.                                                                    |
| 1 min      | Watch a real refused decrypt. Connect any wallet (no tBNB needed) and click the button. | https://sotto-eight-iota.vercel.app/rfq/13   | The relayer answers `NOT_ENTITLED`. The live ACL truth table shows which wallet may read which handle.                                                                    |
| 1 to 3 min | Run the regression check. No wallet.                                                    | `npm install && npm run judge`               | 50 of 50 checks pass: contract pair, RFQs #0 to #2 settled, handle identity, ACL truth table, EIP-170 sizes. This is our own regression script, not an independent audit. |
| 1 min      | Run the contract tests.                                                                 | `npm test`                                   | 27 passing: FHECounter 3, SottoRFQ 15, SottoEscrow 9, including underfunded, zero-bid, forged-proof, score-overflow and blindness cases.                                  |
| 5 min      | Follow the Nym evidence.                                                                | [ROUTING.md](ROUTING.md), `evidence/nym/`    | Flow inventory, IP diff, latency table, cold key fetch, bypass detector test and GATE D results.                                                                          |

**With a wallet (MetaMask or any EIP-1193 wallet on BSC testnet, chain 97):**

1. Get tBNB from the BNB testnet faucet for gas.
2. Open [/buyer](https://sotto-eight-iota.vercel.app/buyer): mint USDCMock (open faucet), shield it
   to cUSDCMock, approve the escrow as operator, and enter budget, weights and window. The app
   encrypts the inputs in the browser, calls `createRfq`, public-decrypts the funding bit and relays
   `attestFunding`.
3. Open [/seller](https://sotto-eight-iota.vercel.app/seller), pick a funded RFQ and submit an
   encrypted bid before its deadline.
4. On an RFQ page (for example [/rfq/13](https://sotto-eight-iota.vercel.app/rfq/13)), anyone can
   `close()` after the deadline, public-decrypt the winner index and call `finalizeReveal()`.
5. Press "try to decrypt it anyway" as a wallet with no ACL right: the relayer answers
   `NOT_ENTITLED`.

A full live round trip needs 3 to 4 wallets and about 8 transactions from RFQ creation to
settlement (plus mint, shield and approval beforehand), with at least the 5-minute minimum bid
window. Owner-recorded runs took about 6 to 8 minutes from creation to settlement. The judge path
above does not require this.

Deployed on BNB Smart Chain testnet (chain 97): `SottoRFQ`
`0x088a1c5d93a06fe43a28dfbf3b845d34e4a842d3`, `SottoEscrow`
`0x6cE3f44522c5d0800ce3F209615ffb6Dab9c3dBE` (created inside the `SottoRFQ` constructor), settled in
cUSDCMock `0xbD875FBC6048461f703691793049Da082CeF9e78` (ERC-7984). Tracks: Zama (FHE core) and Nym
(mixnet transport), one build for the BNB Privacy Hackathon.

**Contents:** [Why Sotto exists](#why-sotto-exists) · [What it does](#what-it-does) ·
[Leak Lens](#leak-lens-the-same-auction-without-sotto) · [Live on BSC testnet](#what-is-live-on-bsc-testnet) ·
[Who learns what](#who-learns-what) · [How it works](#how-it-works) ·
[The Nym layer](#the-nym-layer-hiding-the-messenger) · [Repository layout](#repository-layout) ·
[Run it](#run-it) · [Verification and proof](#verification-and-proof) ·
[Security and limits](#security-model-and-limits) · [Track fit](#track-fit-and-judging-map) ·
[FAQ](#faq) · [License](#license-and-credits) · [Internal review](AUDIT.md) · [Mainnet readiness](MAINNET.md) ·
[Appendix: seller agent](#appendix-post-submission-seller-agent-over-the-mixnet)

---

## Why Sotto exists

Procurement is a market where privacy changes the price. If a buyer's budget is public, every
seller bids at the ceiling. If losing bids are published, competitors can match prices and a
cartel defection is permanently visible. A transparent on-chain RFQ is a spreadsheet anyone can
read, and the same wallet's RPC session usually identifies the bidder at the exact block.

Existing fixes do not close this:

- **Commit-reveal** reveals every bid at the end, which is the leak that enables price matching.
- **A mixer or private RPC** hides the messenger but leaves the numbers in plaintext on chain.
- **A TEE** reintroduces a trusted operator, the thing the product exists to remove.
- **ZK** proves statements about your own secret, not a joint computation over other people's
  secrets.

Sotto splits the problem into two independent layers:

- **FHE hides the numbers.** The auction logic itself runs over ciphertexts on Zama FHEVM: scoring,
  budget gate, argmin and access control are computed without decrypting a bid. Only two values
  per RFQ are ever publicly decrypted: one bit saying the escrow funded fully, and the winner
  index. Losing bids stay ciphertexts forever.
- **Nym hides the messenger.** On-chain addresses and timing remain public. The Node reference
  client sends every application request (BSC RPC reads and writes, relayer encryption and
  decryption, FHE key and CRS download, Sepolia key verification) through the Nym mixnet, and a
  socket-level bypass detector fails the run if anything opens a direct connection after the
  tunnel is ready. The hosted browser app does not use the mixnet.

"Name your price. Not your limit." means the seller names one price without learning the buyer's
ceiling, and the buyer names a budget without it becoming the clearing price.

Sotto is aimed at small agencies and procurement teams running repeat RFQs for verifiable work.
Autonomous seller agents are a later user, not required for the core flow. The contract stops at
award and settlement: delivery and disputes are not handled.

---

## What it does

- **Encrypted RFQ.** The buyer posts an encrypted budget and encrypted scoring weights
  (`wPrice`, `wSpeed`) with a deadline.
- **Proof of funds without proof of balance.** At creation the escrow pulls the budget ciphertext
  from the buyer, so the auction and the escrow hold the same ciphertext handle. The KMS
  public-decrypts one bit (`funded: true/false`) and anyone relays it on-chain with
  `attestFunding()`. Bidding opens only on `true`; an underfunded RFQ is dead and moves no funds.
- **Sealed bids.** Sellers submit encrypted `(price, deliveryDays)` pairs. Up to 6 bids per RFQ.
  Nobody sees a bid, including the buyer and the contract owner.
- **Encrypted scoring and selection.** After the deadline anyone can call `close()`. The contract
  computes `score = wPrice * price + wSpeed * deliveryDays`, gates each bid on
  `price <= budget` and valid input ranges, and picks the lowest eligible score with encrypted
  comparisons. If no bid is eligible, `NO_WINNER` survives.
- **Encrypted range checks.** Weights, prices and delivery times are bounded under encryption
  (`MAX_WEIGHT = 10,000`, `MAX_PRICE = 1e15` token units, `MAX_DAYS = 36,500`) so the score
  arithmetic can never wrap `euint64`. An out-of-range bid or RFQ is stored but can never win, and
  resolves to `NO_WINNER` with a full refund. Zero handles and empty input proofs are rejected.
- **Minimal reveal and atomic settlement.** The KMS public-decrypts only the winner index.
  `finalizeReveal()` verifies the KMS proof on-chain and settles in the same transaction: the
  winner is paid the winning price and the buyer receives the encrypted change. If there were no
  bids, the buyer alone can call `reclaimEmpty()` after the deadline.
- **Readable privacy.** On-chain ACL views (`isBudgetReadable`, `isPriceReadable`) and real relayer
  answers (`NOT_ENTITLED`) let anyone check who can decrypt what.
- **A working web app.** Buyer console, seller console, a public observer ledger that needs no
  wallet, and a per-RFQ record with sealed bids, escrow state, a live ACL truth table,
  role-aware actions and a "try to decrypt it anyway" button.
- **A tested mixnet client.** Fail-closed transport, socket-level bypass detector, ranged FHE
  key and CRS fetch, latency harness, and a complete funded RFQ executed over the mixnet.

---

## Leak Lens: the same auction without Sotto

Run the same three-bid auction (budget 45,000; weights 60/40; bids 42,000/20d, 44,000/5d,
40,000/30d) on a deliberately public baseline (`NaiveRFQ`) and on Sotto. From the baseline's
logs alone, a script reconstructs **9 of 9** secret values: the budget, both weights, every bid
price and delivery time, and the winning price. From Sotto's public state the same lens
reconstructs **0 of 9**; it sees ciphertext handles, the funding bit and the winner index.

| Secret value                 | NaiveRFQ from public logs        | Sotto from public state |
| ---------------------------- | -------------------------------- | ----------------------- |
| Buyer budget                 | 45,000                           | not recoverable         |
| Weights (price / speed)      | 60 / 40                          | not recoverable         |
| Bid A / B / C price and days | 42,000/20 · 44,000/5 · 40,000/30 | not recoverable         |
| **Secret values recovered**  | **9 of 9**                       | **0 of 9**              |

`NaiveRFQ` is written to emit plaintext so the comparison can show the obvious leak; it is not a
production design and not part of Sotto. The relevant serious alternative is commit-reveal, which
still publishes every losing bid at the end. Run it: `npm run leak-lens` (deploys a fresh
baseline, about a minute). Report: [`evidence/leak-lens/report.md`](evidence/leak-lens/report.md).
Baseline contract:
[`0x7c04...ef4e`](https://testnet.bscscan.com/address/0x7c04c529d9b1dc1c338320ae05afac0b0bb7ef4e).

---

## What is live on BSC testnet

| Contract              | Address                                      | Notes                                                                                      |
| --------------------- | -------------------------------------------- | ------------------------------------------------------------------------------------------ |
| `SottoRFQ(cUSDCMock)` | `0x088a1c5d93a06fe43a28dfbf3b845d34e4a842d3` | Deployment tx `0x12676248...85f1`, gas 5,629,582. Runtime 17,714 B (EIP-170 limit 24,576). |
| `SottoEscrow`         | `0x6cE3f44522c5d0800ce3F209615ffb6Dab9c3dBE` | Created inside the `SottoRFQ` constructor, so it cannot be swapped. Runtime 7,062 B.       |
| cUSDCMock             | `0xbD875FBC6048461f703691793049Da082CeF9e78` | ERC-7984 confidential token. Settlement asset.                                             |
| USDCMock              | `0xF468c93b4F9c5Fc72698d0674B7C5c61ceD124DC` | Public faucet token behind cUSDCMock; `mint` is open.                                      |

Live RFQs on that deployment:

| RFQ | Bids        | Outcome                                                                           | What it shows                                                                                                                                                                                                               |
| --- | ----------- | --------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| #0  | 3           | Budget 45,000 cUSDCMock; seller C wins at 40,000.                                 | First full funded auction on the hardened contract: escrow, KMS funding attestation, FHE close, atomic settlement, live denials.                                                                                            |
| #1  | 6 (the cap) | Budget 45,000 cUSDCMock; seller C wins at 40,000; 6-bid close used 1,850,347 gas. | Maximum-size auction under the 20M HCU limit; a 46,000 bid was excluded by the encrypted budget gate.                                                                                                                       |
| #2  | 3           | Budget 1,000 cUSDCMock; seller C wins at 900; 223 mixnet calls, 0 bypasses.       | GATE D: complete RFQ over the Nym mixnet, 13 of 13 checks, seven live `NOT_ENTITLED` denials.                                                                                                                               |
| #10 | 2           | Budget 1,000 cUSDCMock; seller A (`0xBe48...C9a6`) wins at 950.                   | First MetaMask wallet run (2026-12-25); details in STATUS.md.                                                                                                                                                               |
| #11 | 3           | Budget 1,000 cUSDCMock; seller C (`0xE609...CDD4`) wins at 900.                   | Second MetaMask run (2026-12-26) on the 5-minute window; read-only post-settlement relayer checks, 49 of 49.                                                                                                                |
| #12 | 3           | Budget 1,000 cUSDCMock; seller C (`0x65D3...F227`) wins at 900.                   | Third MetaMask run, first on the post-fix build: role rotation, on-camera own-bid decrypts and winner payout; read-only relayer checks, 46 of 46. Refusal probe offered but not clicked.                                    |
| #13 | 4           | Budget 1,000 cUSDCMock; bid #2 (`0xe609...cdd4`) wins at 900.                     | External buyer wallet `0x2983...465f` (mobile creation is owner-attested, not recorded); owner entered all 4 bids; on-camera own-bid decrypt and post-fix `NOT_ENTITLED` refusal click; read-only relayer checks, 55 of 55. |
| #18 | 3           | Budget 1,000 cUSDCMock; seller agent (`0xFfc1...b11c`) wins at 797 (18 days).     | Post-submission seller agent experiment, not part of the core submission: 299 mixnet calls, 23 of 23 checks, 0 bypasses; agent withdrew 797 to public USDCMock. See the appendix below.                                     |

Amounts in the table come from the run logs. On chain they exist only as ciphertext handles; the
only publicly decrypted values per RFQ are the funding bit and the winner index. Tx hashes (as
recorded by the run scripts), gas and balances: [PROOF.md](PROOF.md) section 2. Wallet-run scope,
owner attestation and timing caveats: [STATUS.md](STATUS.md).

---

## Who learns what

| Data                            |    Buyer     | Winning seller | Losing seller | Owner / platform |                Escrow contract                 | Public |
| ------------------------------- | :----------: | :------------: | :-----------: | :--------------: | :--------------------------------------------: | :----: |
| Budget                          |     yes      |       no       |      no       |        no        |             ciphertext access only             |   no   |
| Weights                         |     yes      |       no       |      no       |        no        |                       no                       |   no   |
| Own bid                         |     n/a      |      yes       |      yes      |        no        |                       no                       |   no   |
| Winning bid price               | after reveal |  after reveal  |      no       |        no        | persistent ciphertext access (no decrypt path) |   no   |
| Losing bid                      |      no      |       no       | own bid only  |        no        |                       no                       |   no   |
| Funding bit                     |     yes      |      yes       |      yes      |       yes        |                      n/a                       |  yes   |
| Winner index and winner address |     yes      |      yes       |      yes      |       yes        |                      n/a                       |  yes   |
| Bidder addresses and bid count  |     yes      |      yes       |      yes      |       yes        |                      n/a                       |  yes   |

The escrow is code: it holds ACL on the budget ciphertext and, at reveal, on the winning price
ciphertext so the token can compute transfers. It has no key and never calls decrypt. The contract
owner appears in no ACL. Every decryption right, right by right: [PRIVACY.md](PRIVACY.md).

---

## How it works

### Lifecycle

1. **Buyer funds.** Mints USDCMock, shields it to cUSDCMock (ERC-7984), and sets the escrow as
   operator.
2. **Buyer posts the RFQ.** `createRfq` stores the encrypted budget and weights and calls
   `escrow.deposit`, which pulls the budget with `confidentialTransferFrom`. The RFQ and the
   escrow now reference the same ciphertext handle, not two copies.
3. **KMS attests funding.** The escrow computes `fundingOk = FHE.eq(transferred, amount)` and
   makes that one bit publicly decryptable. The KMS public-decrypts it; anyone relays the proof to
   `attestFunding()`, which checks it on-chain with `FHE.checkSignatures`. `true` opens bidding;
   `false` marks the RFQ `Unfunded` forever.
4. **Sellers bid sealed.** `submitBid` takes encrypted `(price, deliveryDays)` plus an input proof
   bound to the contract and the seller. One bid per address, the buyer cannot bid, maximum 6.
   The contract also computes an encrypted `eligible` bit: `1 <= price <= MAX_PRICE` and
   `1 <= deliveryDays <= MAX_DAYS`.
5. **Deadline passes, `close()` scores in FHE.** For each bid: `score = wPrice * price + wSpeed *
deliveryDays`, `withinBudget = price <= budget`, `eligible = paramsOk AND bid.eligible AND
withinBudget`, `better = eligible AND score < bestScore`. `bestScore` and `winnerIdx` are
   updated with encrypted selects. Strict `<` sends an exact tie to the earlier bid. The loop is
   fixed over `bidCount` with no data-dependent branching.
6. **KMS public-decrypts only the winner index.** `close()` makes `winnerIdx` the only value
   `SottoRFQ` ever makes publicly decryptable (the escrow separately makes the funding bit public).
7. **Reveal and settle atomically.** `finalizeReveal()` checks the KMS proof and the handle. For a
   winner it grants the winning price ciphertext to the buyer, the winning seller and the escrow
   (never the owner, never the public), then calls `escrow.settle`: the winner is paid and
   `change = budget - winningPrice` is computed under FHE and paid to the buyer. `NO_WINNER`
   refunds the full budget. With zero bids, the buyer calls `reclaimEmpty()` after the deadline.

### Encrypted scoring, bounds and gas

- Score is linear: `wPrice * price + wSpeed * deliveryDays`, all `euint64`.
- Budget is a hard gate, not a penalty: a bid above budget can never win.
- **Range checks keep the arithmetic inside `euint64`.** `wPrice` and `wSpeed` must be `<=
10,000`; `price` must be in `[1, 1e15]` (6-decimal units, 1B tokens); `deliveryDays` must be in
  `[1, 36,500]`. The worst-case score is `10,000 * 1e15 + 10,000 * 36,500 = 1.0000000365e19`,
  below `2^64 - 1`. All checks are computed on ciphertexts, so out-of-range values are never
  revealed; they simply can never win. An RFQ with invalid weights, or an auction whose only bids
  are invalid, resolves to `NO_WINNER` and refunds the buyer in full.
- `MAX_BIDS = 6`, `NO_WINNER = 255`. Six is the chosen, live-tested cap: a 6-bid `close()` measures
  11,004,256 HCU and depth 2,114,000 in the mock estimator (limits 20,000,000 and 5,000,000), and
  it succeeded live on BSC testnet. Larger auctions need batching or off-chain scoring.
- `finalizeReveal()` plus escrow settlement measures 1,334,096 HCU, depth 586,000.
- BSC's low fees make the encrypted loop practical: the live 6-bid `close()` cost 1,850,347 gas
  and the 3-bid `close()` cost 1,046,546 gas. `createRfq` costs about 1.26M to 1.31M gas and a
  sealed `submitBid` about 690k to 705k gas.
- Zero handles and empty input proofs are rejected with `BadHandles`, so `FHE.fromExternal(0,
"")` cannot smuggle a free plaintext zero into the auction.

Full per-function rules, contract surface, ACL summary and toolchain detail:
[ARCHITECTURE.md](ARCHITECTURE.md).

### Proof of funds without proof of balance

ERC-7984 safe-math moves either the full amount or zero, never a partial amount. The escrow
compares what actually moved with the requested budget (`FHE.eq`) and publishes one bit. A short
buyer is proven `Unfunded` without revealing any balance, gets no bids and no close, and cannot
touch another RFQ's escrow funds. This closes the silent-partial-deposit hole without adding a
trusted party.

### What the owner can and cannot do

The owner is the deployer. It has no decryption right, cannot move escrow funds and cannot choose
the winner. `attestFunding`, `close` and `finalizeReveal` are permissionless, so anyone can finish
an auction if the owner disappears. In the live scripts and the demo the owner pays gas to relay
KMS proofs as a convenience. `SottoEscrow` rejects every direct call from anyone except its
`SottoRFQ`.

---

## The Nym layer: hiding the messenger

FHE hides values, but the chain still shows which address bid in which block. Without network
privacy, the bid transaction and the wallet's RPC and relayer sessions share an IP address and a
timestamp, and the bidder is identified without breaking any cryptography. The reference client
in `scripts/nym/` closes that gap for the Node client. The hosted browser app does not use the
mixnet.

### What the client does

- **Fail-closed transport** (`transport.mjs`). Arms the detector, brings up the smolmix tunnel,
  closes the setup phase, then replaces `globalThis.fetch`: allowlisted HTTPS hosts go to
  `mixFetch`, `data:` URLs go to the real fetch (an SDK feature probe, no network), and every
  other URL throws `ClearnetBlockedError` before any I/O. The four allowlisted hosts are the BSC
  testnet RPC, the Sepolia RPC (the SDK verifies the FHE key against `KMSGeneration` there), the
  Zama relayer and the Zama key bucket. Configured RPC hosts are added automatically. If the
  mixnet cannot carry a request, the request fails; there is no clearnet fallback.
- **Bounded retries** (`createResilientFetch`). Each mixnet attempt is bounded at 40 s and tried
  up to 3 times through `mixFetch` to the same host. JSON-RPC reads and receipt polls are
  idempotent. A raw transaction broadcast is repeated with identical signed bytes; if the node
  answers "already known" or "already imported", the wrapper returns `keccak256(rawTx)` as the
  hash. A bare "nonce too low" is not treated as success. A caller's own abort signal (for example
  the SDK's 10 s key check) is never overridden.
- **Socket-level bypass detector** (`bypass-detector.mjs`). Subscribes to
  `node:diagnostics_channel` `net.client.socket` before the tunnel exists. Setup endpoints are
  recorded as the only allowed clearnet exceptions; any app-phase direct TCP/TLS connection to
  anything else, including a socket that never resolves, is a bypass and makes the run fail.
- **Fresh-process supervisor** (`supervise.mjs`). Public tunnel setup sometimes times out before
  the tunnel is ready, and the smolmix WASM cannot be re-initialised in the same process. The
  supervisor retries in a fresh process only when `[nym] TUNNEL_READY` never prints. Once the
  tunnel is ready, a later failure is a real application failure and is never retried.
- **Ranged FHE key fetch** (`fhe-key.mjs`). Fetches the public key and the 4.57 MB CRS over the
  mixnet in 64 KiB ranged chunks through the guarded fetch, verifies lengths, retries individual
  chunks and caches the bytes on disk (`.cache/nym/`, gitignored, public data). The SDK still
  verifies the key and CRS digests against the on-chain KMS contract on every run.

### Measured evidence

| Claim                                              | Result                                                                                                                                                                                                                                                  | Evidence                                                         |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| Source IP changes through the mixnet               | Direct `102.91.4.240`, mixnet exit `89.36.161.169`                                                                                                                                                                                                      | `evidence/nym/ip-diff.txt`, `echo-ip.log`                        |
| Cold FHE key and CRS fetch over the mixnet         | Key 33,018 B at +26.8 s; CRS 4,571,368 B in 70 chunks at 911.6 s (4.9 KiB/s); 956.9 s total, then cached                                                                                                                                                | `evidence/nym/fhe-key-cold.log`                                  |
| Latency, 5 runs per cell, direct vs mixnet medians | `rpc-read` 245 to 1,029 ms; `relayer-decrypt` 3,461 to 5,131 ms; `tx-submit` 1,227 to 1,883 ms. 0 bypasses, 32 mixnet calls.                                                                                                                            | `evidence/nym/latency.json`, `latency.md`, ROUTING.md section 5  |
| Encrypt over the mixnet                            | Publicnode Sepolia aborted the SDK's 10 s key-check POSTs and failed in 41.2 s; `sepolia.drpc.org` passed in 57.3 s with 0 bypasses (13 POSTs: one aborted at 10.0 s and was retried, 12 answered in 0.77 to 6.42 s). drpc is the default Sepolia host. | `evidence/nym/encrypt-probe*.log`, ROUTING.md section 5          |
| Detector catches a planted leak                    | 5 of 5 offline tests pass, including a deliberate direct socket to a loopback server during the app phase that throws `BypassDetectedError`                                                                                                             | `scripts/nym/bypass.test.mjs`                                    |
| Live mixnet smoke test                             | 1 of 1 pass: viem read, raw fetch to the relayer, refused non-allowlisted host, 0 bypasses, 3 mixnet calls                                                                                                                                              | `evidence/nym/mixnet-test.log`                                   |
| GATE D: complete funded RFQ over the mixnet        | RFQ #2: 223 mixnet fetch calls, 13 of 13 checks `[ok]`, 7 live `NOT_ENTITLED` denials, 0 bypasses, 0 app sockets, 508.4 s total including the 210 s bid window; four parallel encrypts in 71.5 s                                                        | `evidence/nym/e2e-rfq.json`, `e2e-rfq.log`, ROUTING.md section 7 |

Recorded Nym runs set `BSC_TESTNET_RPC_URL=https://data-seed-prebsc-1-s1.bnbchain.org:8545`
because `bsc-testnet-rpc.publicnode.com` answered "txpool is full" to transactions that day. The
default stays publicnode, and whichever host is configured is allowlisted automatically.

The passing GATE D run also recorded three refused non-allowlisted requests. They came from the
Nym client's own background node-set refresh to `validator.nymtech.net` (rewarded-set,
mixnodes/active, entry-gateways). The fail-closed guard threw `ClearnetBlockedError` before any
I/O, the detector stayed clean (0 bypasses), and the run passed all 13 checks. The trace now logs
each refused URL, and `e2e-rfq.json` stores them.

### Where the mixnet boundary sits

The deployed Next.js app is a browser showcase. It reads chain state through a same-origin
`/api/rpc` route and the SDK's Sepolia key check through `/api/sepolia`; both are read-only
passthroughs (method allowlist, streaming 32 KiB body cap, 1 MiB response cap, bounded per-client
rate limit, one server retry, `eth_getLogs` range cap), not the mixnet. The mixnet guarantee is
made and tested by the Node reference client in `scripts/nym/`, which drives the same SDK and
contracts. A browser build that holds the guarantee would need the mixnet WebAssembly client in
the page or a local Nym client. This boundary is also stated in [ROUTING.md](ROUTING.md) and
[LIMITATIONS.md](LIMITATIONS.md). Full flow inventory, raw latency samples and limits:
[ROUTING.md](ROUTING.md).

---

## Repository layout

```
contracts/
  SottoRFQ.sol            sealed-bid auction, FHE scoring, range checks, funding attestation, reveal, reclaim
  SottoEscrow.sol         vault created by SottoRFQ: deposit, KMS-checked funding bit, atomic settlement
  mocks/                  MockConfidentialUSD, test-only ERC-7984 mock with safe-math semantics
  bench/                  NaiveRFQ, deliberately public baseline for Leak Lens
test/                     27 Hardhat tests: FHECounter (3), SottoRFQ (15), SottoEscrow (9)
scripts/
  sotto-testnet.mjs       full live funded auction on BSC testnet (3 to 6 bids)
  spike.mjs               Gate A: FHECounter encrypt, increment, decrypt
  token-spike.mjs         USDCMock mint, shield to cUSDCMock, confidential transfer, decrypt checks
  judge.mjs               50-check regression over RFQs #0 to #2 (own check, not an independent audit)
  export-web-abi.mjs      regenerates web/src/lib/abi.ts from Hardhat artifacts
  artifact-size.mjs       runtime bytecode sizes against EIP-170
  nym/                    Nym mixnet reference client, bypass detector, key fetch, latency, GATE D
  agent/                  post-submission seller agent: cost model, core, ERC-8004 stub, CLI, mixnet demo
web/                      Next.js 16 app: /, /buyer, /seller, /observer, /leak, /rfq/[id], /api/rpc, /api/sepolia
evidence/nym/             raw logs and JSON behind every Nym number in ROUTING.md (incl. agent-rfq.*)
evidence/live/            live testnet run logs and stills for RFQs #0 to #13
ROUTING.md                Nym flow inventory, bypass detector, IP diff, latency, key fetch, GATE D, limits
ARCHITECTURE.md           contracts, per-function rules, ACL summary, clients, toolchain
PRIVACY.md                disclosure matrix and every decryption right
THREAT_MODEL.md           adversaries, what each learns, contract attacks and mitigations
SECURITY.md               invariants, design controls, scope, reporting
PROOF.md                  every claim mapped to a test, a live transaction or a saved log
LIMITATIONS.md            what still leaks and what is not solved
STATUS.md                 build log, live evidence, wallet-run scope, archived run notes
AUDIT.md                  internal review log (not third-party)
MAINNET.md                what is ready, costs, deployment checklist, gaps before mainnet
```

---

## Run it

### Requirements

- Node.js >= 22.23.4 and npm >= 10 (built and verified on Node v26.13.0).
- A throwaway BSC testnet key with tBNB for live scripts, and a BSC testnet RPC.
- A browser wallet on BSC testnet (chain 97) for wallet flows.
- Outbound HTTPS and WebSocket to the public Nym mixnet for the Nym scripts. They take minutes,
  not seconds.

### Contracts and tests

```bash
npm install
npm run compile          # hardhat build
npm test                 # 27 passing
npm run judge            # 50 of 50 checks over RFQs #0 to #2 (after compile)
npm run build:ts         # root typecheck
npm run lint:ts          # eslint
npm run abi:web          # regenerate web/src/lib/abi.ts after contract changes
npm run artifact-size    # runtime bytecode vs the 24,576 B limit
```

### Web app

```bash
cd web
npm install
npm run dev              # http://localhost:3000
# or
npm run build && npm run start
```

| Variable                   | Default                                      | Notes                                                                                                                  |
| -------------------------- | -------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `NEXT_PUBLIC_RPC_URL`      | `https://bsc-testnet-rpc.publicnode.com`     | Upstream RPC. Browser reads go through the same-origin `/api/rpc` route (read-only, retried).                          |
| `RPC_URL`                  | none                                         | Optional server-only upstream override used by `/api/rpc` (for example a keyed RPC).                                   |
| `SEPOLIA_RPC_URL`          | `https://sepolia.drpc.org`                   | Server-only upstream for `/api/sepolia`, which carries the FHE SDK's `KMSGeneration` key check.                        |
| `NEXT_PUBLIC_SOTTO_RFQ`    | `0x088a1c5d93a06fe43a28dfbf3b845d34e4a842d3` | `SottoRFQ(cUSDCMock)` on BSC testnet.                                                                                  |
| `NEXT_PUBLIC_SOTTO_ESCROW` | `0x6cE3f44522c5d0800ce3F209615ffb6Dab9c3dBE` | Escrow created by that `SottoRFQ`.                                                                                     |
| `TRUST_PROXY_HEADERS`      | none                                         | Set to `1` only behind a reverse proxy that overwrites `x-real-ip`; Vercel platform headers are trusted automatically. |

The app has no custodial backend and no user database: static pages, one dynamic route
(`/rfq/[id]`) and two read-only route handlers (`/api/rpc`, `/api/sepolia`). It is not the mixnet
client; browser reads use clearnet RPC proxies. `COOP: same-origin` and `COEP: require-corp`
headers are set in `next.config.ts` for the SDK's WASM crypto, alongside `X-Frame-Options: DENY`,
`Referrer-Policy`, `Permissions-Policy` and a `frame-ancestors 'none'` CSP; `X-Powered-By` is
disabled. More detail: [web/README.md](web/README.md).

### Live testnet scripts

Copy `.env.example` to `.env` and set:

| Variable                  | Notes                                                                                                          |
| ------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `BSC_TESTNET_RPC_URL`     | BSC testnet JSON-RPC. Default `https://bsc-testnet-rpc.publicnode.com`.                                        |
| `BSC_TESTNET_PRIVATE_KEY` | Throwaway testnet key used as owner and deployer. Never a real key.                                            |
| `SEPOLIA_RPC_URL`         | Optional, Nym scripts only. Default `https://sepolia.drpc.org` (used for the SDK's `KMSGeneration` key check). |

```bash
npm run sotto-testnet                          # deploy a fresh SottoRFQ(cUSDCMock) and run a 3-bid funded auction
node scripts/sotto-testnet.mjs --sellers 6     # fresh deployment, 6 bids (the cap)
node scripts/sotto-testnet.mjs --reuse 0x088a1c5d93a06fe43a28dfbf3b845d34e4a842d3
npm run token-spike                            # USDCMock mint, shield, confidential transfer, decrypt checks
npm run spike                                  # Gate A: FHECounter encrypt, increment, decrypt
node scripts/nym/inspect-rfq.mjs               # read-only inspector: RFQs, deposit states, balances, nonces
```

`sotto-testnet.mjs` creates throwaway buyer and seller wallets in `.sotto-wallets.json`, tops them
up with dust tBNB from the deployer, runs the full lifecycle and checks balances, ACLs and live
decryption denials. State files (`.env`, `.sotto-wallets.json`, `.sotto-address`, `.cache/`) are
gitignored.

### Nym mixnet scripts

```bash
# offline, no tunnel needed
node --test scripts/nym/bypass.test.mjs scripts/nym/fhe-key.test.mjs

# live, wrapped in the fresh-process supervisor
node scripts/nym/supervise.mjs -- node --test scripts/nym/mixnet.test.mjs
node scripts/nym/supervise.mjs -- node scripts/nym/echo-ip.mjs --save
node scripts/nym/supervise.mjs -- node scripts/nym/warm-key.mjs
node scripts/nym/supervise.mjs -- node scripts/nym/latency.mjs --runs 5 --flows rpc-read,relayer-decrypt,tx-submit --save

# GATE D: complete funded RFQ over the mixnet (the recorded run used the BNB seed RPC)
# PowerShell:
$env:BSC_TESTNET_RPC_URL='https://data-seed-prebsc-1-s1.bnbchain.org:8545'
node scripts/nym/supervise.mjs --attempts 6 --setup-timeout 110 -- scripts/nym/rfq-e2e.mjs --save
```

Notes for reproducing the live mixnet runs:

- `latency.mjs` and `rfq-e2e.mjs` target the deployed `SottoRFQ` `0x088a1c5d...42d3` and reuse the
  buyer and seller wallets in `.sotto-wallets.json`, which `npm run sotto-testnet` creates. Run
  that once first, or supply your own wallet file.
- The first `warm-key.mjs` run fetches the FHE public key and CRS over the mixnet and takes about
  16 minutes on the public mixnet (about 5 KiB/s effective). Later runs reuse
  `.cache/nym/fhe-key-97.*`.
- Public tunnel setup is flaky: roughly one attempt in two fails with an entry gateway or IPR
  connect timeout. `supervise.mjs` retries only when the tunnel never becomes ready. Once
  `[nym] TUNNEL_READY` prints, a failure is real and is not retried.
- `rfq-e2e.mjs --deadline <seconds>` controls the bid window (default 210 s). `--save` writes
  `evidence/nym/e2e-rfq.json` and `e2e-rfq.log`.
- `latency.mjs` accepts `--flows`; the recorded table used `rpc-read,relayer-decrypt,tx-submit`
  (the `encrypt` flow needs the FHE key and is documented separately).
- Set `NYM_TRACE=1` to print every mixnet request and reply, including refused URLs.

---

## Verification and proof

| Check                          | Result                                                                                                                                                                                                                                           | Evidence                                                                |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------- |
| Regression check               | 50 of 50 checks pass, no wallet; covers the contract pair and RFQs #0 to #2. Own script, not an independent audit.                                                                                                                               | `npm run judge`                                                         |
| Leak Lens                      | From the deliberately public baseline (`NaiveRFQ`) logs, 9 of 9 secret values are reconstructable; from Sotto public state, 0 of 9.                                                                                                              | `npm run leak-lens`, `evidence/leak-lens/report.md`                     |
| Contract tests                 | 27 passing: FHECounter 3, SottoRFQ 15, SottoEscrow 9.                                                                                                                                                                                            | `npm test`                                                              |
| HCU estimates                  | 6-bid `close()` 11,004,256 HCU / depth 2,114,000; settlement 1,334,096 HCU / depth 586,000.                                                                                                                                                      | test output, PROOF.md section 1                                         |
| Type checks and lint           | Root and web type checks clean; eslint and Prettier clean; `next build` clean.                                                                                                                                                                   | `npm run build:ts`, `npm run lint`, PROOF.md section 3                  |
| Live auctions                  | RFQ #0 (3 bids), #1 (6 bids), #2 (3 bids over the mixnet) funded, closed, revealed and settled.                                                                                                                                                  | PROOF.md section 2, `evidence/live/`                                    |
| Human wallet runs              | RFQ #10 to #13: owner-driven MetaMask runs on the deployed app, settled; on-chain ACL tables, public winner indices, refusals where recorded, and read-only relayer checks. RFQ #13 buyer wallet is external; mobile creation is owner-attested. | `evidence/live/gatec-2026-12-25` to `gatec-2026-12-27-rfq13`, STATUS.md |
| Blindness                      | ACL views agree and the real relayer returns `NOT_ENTITLED` for owner, losing sellers, buyer on losing bids, and owner on the budget.                                                                                                            | PROOF.md section 2, PRIVACY.md                                          |
| Nym offline tests              | `bypass.test.mjs` 5 of 5, `fhe-key.test.mjs` 2 of 2.                                                                                                                                                                                             | `node --test scripts/nym/bypass.test.mjs scripts/nym/fhe-key.test.mjs`  |
| Nym live smoke test            | 1 of 1, 0 bypasses, 3 mixnet calls, tunnel setup 11.8 s.                                                                                                                                                                                         | `evidence/nym/mixnet-test.log`                                          |
| Nym GATE D                     | 13 of 13 checks `[ok]`, 223 mixnet calls, 0 bypasses, 508.4 s including the 210 s bid window.                                                                                                                                                    | `evidence/nym/e2e-rfq.json`, `e2e-rfq.log`                              |
| Seller agent (post-submission) | RFQ #18: 23 of 23 checks, 299 mixnet calls, 0 bypasses, 955.4 s; 6 cost-model unit tests passing.                                                                                                                                                | `evidence/nym/agent-rfq.json`, `npm run test:agent`                     |

**Evidence scope.** The contract tests, live RFQs, ACL reads and relayer denials are reproducible
from the repo. Wallet-run steps are owner-driven and some claims are owner-attested. On camera:
RFQ #12 own-bid DECRYPT clicks for all three sellers and the winner payout; RFQ #13 own-bid
decrypt for the owner / bidder #3 wallet (`920 cUSDC / 13 days`) and a post-fix `NOT_ENTITLED`
refusal click on the winning amount from that same wallet; and the owner-supplied phone recording
of the fixed build, where the connected buyer wallet decrypts RFQ #13 budget `1,000 cUSDC`,
weights `60 / 40` and winning amount `900 cUSDC` after settlement. Attested, not on camera:
mobile creation on a phone, buyer independence, a winning-seller post-settlement DECRYPT click, a
non-owner operator, and active-work timing under 90 seconds (RFQ #13 chain create-to-settlement
was 6 min 45 s including about 59 s deadline wait, which is not an active-work measurement by
itself). Also not yet shown: mainnet deployment, an external audit, and the browser app routing
through the mixnet. Full claim-to-evidence map: [PROOF.md](PROOF.md); run log, video caveats and
full attestation scope: [STATUS.md](STATUS.md).

---

## Security model and limits

- **Trust assumptions.** Correct execution relies on Zama's KMS threshold network for public and
  user decryptions, the relayer for input proofs, and the FHEVM coprocessor, the standard FHEVM
  assumptions on BSC testnet.
- **Owner.** No decryption rights, no control over escrow funds or outcomes; convenience only.
  `attestFunding`, `close` and `finalizeReveal` are permissionless.
- **Escrow.** Immutable, created by the RFQ, and every mutating call is `onlyRfq`.
- **Public by design.** Bidder addresses, bid blocks, bid count (up to 6), the funding bit, the
  winner index and winner address, gas and transaction sizes. Sotto hides what was bid, not who
  bid.
- **Budget probing across rounds.** A winning seller learns their price was at or below budget;
  losing sellers learn nothing about the budget. Repeated wins at different prices can narrow a
  range over time. Rate limits or fresh buyer addresses mitigate it; the contract does not prevent
  it.
- **Sybil bids.** One bid per address per RFQ is enforced; one seller with many wallets is not.
  Six wallets can fill all six slots with junk bids and force `NO_WINNER`. ERC-8004 identities
  plus stake are the intended direction.
- **Six bids per RFQ.** The chosen cap: the encrypted loop fits the FHEVM HCU limit up to 6 bids
  (11.0M of 20M HCU measured). More bids need batched or off-chain scoring.
- **Fixed scoring shape.** Score is `wPrice * price + wSpeed * deliveryDays` with a hard budget
  gate and encrypted input bounds. Other criteria need new encrypted inputs.
- **Settlement on reveal.** `finalizeReveal` pays the winner when the index is revealed. There is
  no delivery proof or dispute window in the contract; buyers should use it for work they can
  verify.
- **KMS liveness.** Once a bid exists, closing and refunding need KMS public decryptions. A
  `Funded` zero-bid RFQ can be reclaimed by the buyer after the deadline without an additional KMS
  reveal proof; the one-time funding attestation is still required first.
- **Nym limits.** A global passive adversary that observes both ends of a flow can attempt timing
  correlation. Tunnel setup is clearnet by necessity. Bulk throughput is about 5 KiB/s effective
  (8 KiB/s ceiling), which is why the CRS is fetched once and cached. The hosted web app does not
  use the mixnet.
- **Seller agent (post-submission).** Scripted demo, not part of the core submission; limits are
  in the appendix below.
- **Testnet only.** No external audit (`AUDIT.md` is an internal review, not third-party). Mainnet needs an
  independent audit, a production confidential settlement asset with a relayer SLA, and seller
  identity with a bond.

Full threat model: [THREAT_MODEL.md](THREAT_MODEL.md). Invariants and scope:
[SECURITY.md](SECURITY.md). What still leaks: [LIMITATIONS.md](LIMITATIONS.md).

---

## Track fit and judging map

Sotto is submitted to both Zama and Nym with one build; the organisers confirmed in the BNB Hack
Telegram that one project can enter multiple partner tracks.

**Zama**

| What judges look for         | Where Sotto answers it                                                                                                                                                                                                                              |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Use case                     | Sealed-bid procurement where a public budget anchors every bid and public losing bids make collusion enforceable. Aimed at small agencies and procurement teams running repeat RFQs for verifiable work. See [Why Sotto exists](#why-sotto-exists). |
| Confidentiality design       | Encrypted budget, weights and bids; FHE scoring, budget gate and range checks; only the funding bit and winner index are public; ACL matrix and live `NOT_ENTITLED` denials. See [PRIVACY.md](PRIVACY.md) and [THREAT_MODEL.md](THREAT_MODEL.md).   |
| Functionality on BSC testnet | Deployed `SottoRFQ` and `SottoEscrow`, live funded auctions #0, #1 and #2 on the hardened deployment, wallet runs #10 to #13, cUSDCMock settlement, and a working Next.js app with buyer, seller and observer views. See [PROOF.md](PROOF.md).      |
| User experience              | Sealed chips instead of raw handles, role-aware actions, one-click decrypt for entitled wallets, an observer ledger that needs no wallet, and a live ACL truth table on every RFQ.                                                                  |
| Mainnet readiness            | 27 tests, clean type checks and lint, `next build`, `SECURITY.md`, `THREAT_MODEL.md`, `PRIVACY.md`, `LIMITATIONS.md`, a `LICENSE`, and reproducible scripts. No external audit yet; testnet only; see [MAINNET.md](MAINNET.md).                     |

**Nym**

| Checklist item                                            | Where Sotto answers it                                                                                                                                             |
| --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Flow inventory with justified clearnet exceptions         | ROUTING.md section 2: 15 rows; clearnet only for tunnel setup before the app phase.                                                                                |
| Source IP with and without the mixnet                     | `evidence/nym/ip-diff.txt`: direct `102.91.4.240`, mixnet exit `89.36.161.169`.                                                                                    |
| Bypass detection and prevention                           | `bypass-detector.mjs` on `node:diagnostics_channel`; `bypass.test.mjs` 5 of 5 including a planted leak; 0 bypasses in the live smoke test, latency run and GATE D. |
| Latency for at least 3 real flows, 5 runs, median and p95 | ROUTING.md section 5, `evidence/nym/latency.json` and `latency.md`; encrypt documented separately.                                                                 |
| End-to-end BNB Chain functionality over the mixnet        | GATE D, RFQ #2: 223 mixnet calls, 13 of 13 checks, 0 bypasses, 7 denials.                                                                                          |
| Explicit BNB stack usage                                  | ROUTING.md section 8: BSC testnet, cUSDCMock, USDCMock, BSC JSON-RPC, Zama FHEVM on BSC.                                                                           |

---

## FAQ

**Why not commit-reveal?** Commit-reveal reveals every bid at the end. That is the leak that
enables price matching and collusion. In Sotto, losing bids are never revealed; the score is
computed without decrypting them.

**Can the owner or the platform see my bid?** No. The owner appears in no ACL. The live runs show
the owner denied on the budget, the winning amount and losing bids, both in ACL views and from the
relayer (`NOT_ENTITLED`).

**How do I know the buyer can pay?** The budget ciphertext is escrowed when the RFQ is created and
the KMS attests one bit before bidding opens. If the buyer is short, the RFQ is marked `Unfunded`
and never opens. The amount is never revealed.

**Is the budget really secret from sellers?** Yes. The budget check is an encrypted comparison
inside `close()`. The only public outputs are the funding bit and the winner index. A winning
seller learns that their price was within budget; losing sellers learn nothing about it. The
budget-probing caveat is in [LIMITATIONS.md](LIMITATIONS.md).

**What happens if nobody bids, or no bid is within budget?** With zero bids, the buyer calls
`reclaimEmpty()` after the deadline and gets the full budget back. If bids exist but none is
eligible (over budget or out of range), `close()` leaves `NO_WINNER` and `finalizeReveal()`
refunds the full budget.

**Why is the cap 6 bids?** The encrypted scoring loop measures 11.0M HCU for 6 bids against the
20M HCU transaction limit. Six is the largest auction we live-tested; larger sizes would need
batched or off-chain scoring.

**Why Nym if FHE already hides the bids?** FHE hides values, not metadata. Without the mixnet, a
bid transaction and the wallet's RPC session share an IP and a timestamp, which identifies the
bidder without breaking any cryptography.

**Does the live web app use the mixnet?** No. The hosted app is a browser showcase that reads
chain state through `/api/rpc` and `/api/sepolia`. The mixnet guarantee is made and tested by the
Node reference client in `scripts/nym/`; the boundary is stated in [ROUTING.md](ROUTING.md).

**Is Sotto audited or on mainnet?** No. Contracts are on BSC testnet only and have an internal
review, not a third-party audit. `AUDIT.md` is our own internal review log.

**Does Sotto handle delivery or disputes?** No. Settlement pays the winner when the result is
revealed. There is no delivery proof, buyer acceptance step, milestone or dispute window.

**What is the seller agent?** A post-submission experiment over the mixnet, separate from the
submitted product. It won RFQ #18 in one scripted run and does not change the contracts, the app
or the submitted flow.

---

## License and credits

The repository is licensed under the BSD 3-Clause Clear License in [LICENSE](LICENSE), inherited
from the Zama FHEVM Hardhat template (`zama-ai/fhevm-hardhat-template`).

Built with Zama FHEVM (`@fhevm/solidity`, `@zama-fhe/sdk`), the Nym mixnet
(`@nymproject/mix-fetch`), viem, Hardhat 3 and Next.js. The test mock mirrors the ERC-7984
semantics of OpenZeppelin's confidential contracts. Testnet only; not externally audited; not
financial advice.

---

## Appendix: post-submission seller agent over the mixnet

This is a post-submission enhancement (2026-12-28). It does not change the deployed contracts, the
web app, the four submission links or the submitted flow.

`scripts/agent/` holds a small seller agent shared by a standalone CLI and a live demo: a private
cost model, a watch/price/bid/settle/withdraw core, an ERC-8004 adapter stub over the canonical
BSC testnet registries, and a mixnet demo. In one scripted run on 2026-12-28 the agent won RFQ #18
at 797 cUSDC / 18 days against two scripted rivals: **299 mixnet fetch calls, 0 bypasses, 23 of
23 checks, 955.4 s total**. It reused `agentId 3469` and the buyer wallet recorded feedback of
100 on the ERC-8004 Reputation Registry.

**Limits:** there is no delivery or fulfilment step; the agent prices against its own assumptions
because the buyer's budget and weights are encrypted; the example cost model is public in the
repo; the buyer wallet records feedback because the registry rejects self-feedback; ERC-8004 is
an adapter stub; withdrawing 797 cUSDCMock to public USDCMock makes that amount public; and this
is one passing run on flaky public mixnet setup, not a reliability benchmark. Earlier test history
(`agentId 3464`, RFQs #14 and #15, abandoned RFQ #16) is not evidence. Full transaction table and
read-back: [PROOF.md](PROOF.md#rfq-18-seller-agent-over-the-nym-mixnet-post-submission-2026-12-28),
run notes: [STATUS.md](STATUS.md), routing details: [ROUTING.md](ROUTING.md) section 7b.

### Seller agent scripts

```bash
npm run test:agent                                      # 6 offline cost-model tests
npm run agent -- price                                  # quote from the example model, no network
npm run agent -- status                                 # agent wallet, agentId, balances, ERC-8004 deal count
npm run agent -- watch --lookback 3                     # list open funded RFQs on direct RPC
node scripts/nym/supervise.mjs -- node scripts/agent/sotto-agent.mjs watch --mixnet
npm run agent:demo                                      # full live RFQ + agent + ERC-8004 + withdraw over the mixnet
```

Any CLI command accepts `--mixnet` to route every request through the fail-closed Nym transport and
`--model <path>` to load a private cost model from outside the repo. `register` registers the agent
identity once, `record --rfq <id>` sends buyer feedback, and `withdraw` unshields the agent's
cUSDCMock balance to public USDCMock. `npm run agent:demo` runs `agent-rfq-mixnet.mjs --deadline 600
--save` under the fresh-process supervisor, writes `evidence/nym/agent-rfq.{json,log}`, and needs
the buyer and seller wallets in `.sotto-wallets.json` plus a funded buyer (the agent key is created
on first use in the same gitignored file). Registration and the demo are separate on purpose: the
recorded demo reused `agentId 3469` and did not re-register. Public mixnet runs can take minutes and
may need supervisor retries before the tunnel comes up.
