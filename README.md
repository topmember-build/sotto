# Sotto

[![CI](https://github.com/topmember-build/sotto/actions/workflows/main.yml/badge.svg)](https://github.com/topmember-build/sotto/actions/workflows/main.yml)
![tests](https://img.shields.io/badge/tests-27%20passing-2FA46A)
![judge](https://img.shields.io/badge/judge-50%20checks%20live-5BA4FF)
![network](https://img.shields.io/badge/network-BSC%20testnet-FFCC33)
![license](https://img.shields.io/badge/license-BSD--3--Clause--Clear-black)

**Name your price. Not your limit.**

**Leak Lens result:** the same three-bid auction on a deliberately public baseline leaks **9 of 9** secret values from its logs. On Sotto, the same lens recovers **0 of 9**. [See the comparison](https://sotto-eight-iota.vercel.app/leak) · [Evidence](evidence/leak-lens/report.md)

**[3-min demo](https://youtu.be/6-cGQztGGwk)** · **[X post](https://x.com/0x_valid/status/2137490171947844024)** · **[Live app](https://sotto-eight-iota.vercel.app)** · **[Leak Lens](https://sotto-eight-iota.vercel.app/leak)** · **[Proof](PROOF.md)** · **[Nym routing report](ROUTING.md)** · **[Seller agent](#seller-agent-post-submission-demo)** · **[Audit](AUDIT.md)** · **[Mainnet readiness](MAINNET.md)** · **[Limits](LIMITATIONS.md)** · **[Code](https://github.com/topmember-build/sotto)**

Sotto is a confidential RFQ (sealed-bid procurement) protocol on BNB Smart Chain. A buyer posts a
job with an encrypted budget and encrypted scoring weights. Sellers submit encrypted prices and
delivery times. Zama FHEVM scores every bid, enforces the budget and picks the winner without
decrypting any bid. Losing bids are never decryptable, by anyone. A Nym mixnet reference client
hides who sent which request.

## Disclosure matrix

| Value             | Buyer | Winning seller | Losing seller | Owner / platform | Public chain |
| ----------------- | ----- | -------------- | ------------- | ---------------- | ------------ |
| Budget            | yes   | no             | no            | no               | no           |
| Weights           | yes   | no             | no            | no               | no           |
| Own bid           | -     | yes            | yes           | no               | no           |
| Competing bids    | no    | no             | no            | no               | no           |
| Winner identity   | yes   | yes            | yes           | yes              | yes          |
| Settlement amount | yes   | yes            | no            | no               | no           |

**Why FHE is load-bearing:** commit-reveal reveals every bid at the end; a mixer or private RPC
hides the messenger but not the numbers; a TEE brings back a trusted operator; ZK proves
statements about your own secret, not joint computation over other people's secrets. FHE is the
only primitive here that gives a public computation over mutually secret inputs with no trusted
party. **Why BNB Chain:** a 6-bid encrypted auction fits the 20M HCU transaction limit (11.0M
measured), and BSC fees make it viable.

## Try it in 60 seconds

| Time  | What to do                                             | Where                                                                                                       | What you should see                                                                                 |
| ----- | ------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| 15 s  | See what a public auction leaks. No wallet.            | https://sotto-eight-iota.vercel.app/leak                                                                    | The baseline's logs reconstruct budget, weights and every bid; Sotto's public state gives 0 of 9.   |
| 30 s  | Run the live judge check. No wallet.                   | `npm install && npm run judge`                                                                              | 50 of 50 checks pass: contract pair, settled RFQs, handle identity, ACL truth table, EIP-170 sizes. |
| 30 s  | Open the public ledger. No wallet.                     | https://sotto-eight-iota.vercel.app/observer                                                                | Three settled auctions, twelve sealed bids, handles and a funding bit.                              |
| 2 min | Open the 6-bid maximum auction and the mixnet auction. | [/rfq/1](https://sotto-eight-iota.vercel.app/rfq/1) and [/rfq/2](https://sotto-eight-iota.vercel.app/rfq/2) | Sealed bid chips, escrow handle identity, the live ACL truth table and what the public learns.      |
| 2 min | Run the contract tests.                                | `npm test`                                                                                                  | 27 passing tests: FHECounter 3, SottoRFQ 15, SottoEscrow 9.                                         |

Deployed on BNB Smart Chain testnet (chain 97): `SottoRFQ` `0x088a1c5d93a06fe43a28dfbf3b845d34e4a842d3`, `SottoEscrow` `0x6cE3f44522c5d0800ce3F209615ffb6Dab9c3dBE` (created inside the `SottoRFQ` constructor), settled in cUSDCMock `0xbD875FBC6048461f703691793049Da082CeF9e78` (ERC-7984). Tracks: Zama (FHE core) and Nym (mixnet transport), one build for the BNB Privacy Hackathon.

**Contents:** [Disclosure matrix](#disclosure-matrix) · [Try it in 60 seconds](#try-it-in-60-seconds) ·
[Why Sotto exists](#why-sotto-exists) · [What it does](#what-it-does) ·
[Leak Lens](#leak-lens-the-same-auction-without-sotto) ·
[Try it now](#try-it-now-for-judges) · [Live on BSC testnet](#what-is-live-on-bsc-testnet) ·
[Who learns what](#who-learns-what) · [How it works](#how-it-works) ·
[The Nym layer](#the-nym-layer-hiding-the-messenger) · [Seller agent](#seller-agent-post-submission-demo) · [Repository layout](#repository-layout) ·
[Run it](#run-it) · [Verification and proof](#verification-and-proof) ·
[Security and limits](#security-model-and-limits) · [Track fit](#track-fit-and-judging-map) ·
[FAQ](#faq) · [License](#license-and-credits) · [Audit log](AUDIT.md) · [Mainnet readiness](MAINNET.md)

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
  tunnel is ready.

"Name your price. Not your limit." means the seller names one price without learning the buyer's
ceiling, and the buyer names a budget without it becoming the clearing price.

Sotto is built for small agencies and freelance teams bidding for on-chain work, and for
autonomous agents that need to buy or sell services without publishing their reservation price.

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
- **A seller agent over the mixnet (post-submission demo).** A small autonomous seller watches
  funded RFQs, prices from a private cost model, seals a bid over the Nym tunnel, records the
  completed deal on ERC-8004, and withdraws its encrypted proceeds. It won live RFQ #18 at 797
  cUSDC. It does not change the deployed contracts or the submitted flows.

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

Run it: `npm run leak-lens` (deploys a fresh baseline, about a minute). Report:
[`evidence/leak-lens/report.md`](evidence/leak-lens/report.md). Baseline contract:
[`0x7c04...ef4e`](https://testnet.bscscan.com/address/0x7c04c529d9b1dc1c338320ae05afac0b0bb7ef4e).
`NaiveRFQ` exists only to make the leak visible and is not part of Sotto.

---

## Try it now (for judges)

| Time   | What to do                                                               | Where                                                                                                       | What you should see                                                                                                                                                                              |
| ------ | ------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 30 s   | Open the public ledger. No wallet needed.                                | https://sotto-eight-iota.vercel.app/observer                                                                | Every live RFQ with its sealed budget handle, public funding bit, state and winner. RFQ #0, #1 and #2 are settled: three funded auctions, twelve sealed bids.                                    |
| 30 s   | Run the live judge check. No wallet.                                     | `npm install && npm run judge`                                                                              | 50 of 50 checks pass: contract pair, RFQ #0 to #2 settled, budget handle equals escrow deposit handle, owner blind to the budget and all 6 bids, buyer and winner limited, stranger blind.       |
| 2 min  | Open the 6-bid maximum auction and the mixnet auction. No wallet needed. | [/rfq/1](https://sotto-eight-iota.vercel.app/rfq/1) and [/rfq/2](https://sotto-eight-iota.vercel.app/rfq/2) | Sealed bid chips, the escrow card (RFQ budget handle equals escrow deposit handle), the live ACL truth table (owner and losing sellers denied), and a plain statement of what the public learns. |
| 2 min  | Run the contract tests.                                                  | `npm test`                                                                                                  | 27 passing tests (FHECounter 3, SottoRFQ 15, SottoEscrow 9), including underfunded, zero-bid, forged-proof, score-overflow and blindness cases.                                                  |
| 5 min  | Read the live transactions.                                              | [PROOF.md](PROOF.md)                                                                                        | Every step of RFQ #0 (3 bids), #1 (6 bids) and #2 (GATE D over the mixnet) with tx hashes, gas, balances and denials.                                                                            |
| 5 min  | Check the chain yourself.                                                | `SottoRFQ` at `0x088a1c5d93a06fe43a28dfbf3b845d34e4a842d3`                                                  | `isBudgetReadable(1, owner)` is `false`; `isPriceReadable(1, 0, buyer)` is `false`; `isPriceReadable(1, 2, buyer)` is `true`.                                                                    |
| 10 min | Follow the Nym evidence.                                                 | [ROUTING.md](ROUTING.md), `evidence/nym/`                                                                   | Flow inventory, IP diff, latency table, cold key fetch, bypass detector test and GATE D results.                                                                                                 |

**With a wallet (MetaMask or any EIP-1193 wallet on BSC testnet, chain 97):**

1. Get tBNB from the BNB testnet faucet for gas.
2. Open [/buyer](https://sotto-eight-iota.vercel.app/buyer): mint USDCMock (open faucet), shield it
   to cUSDCMock, approve the escrow as operator, enter budget, weights and window. The app
   encrypts the inputs in the browser, calls `createRfq`, public-decrypts the funding bit and
   relays `attestFunding`.
3. Open [/seller](https://sotto-eight-iota.vercel.app/seller), pick a funded RFQ and submit an
   encrypted bid before its deadline.
4. On an RFQ page (for example [/rfq/2](https://sotto-eight-iota.vercel.app/rfq/2)), anyone can
   `close()` after the deadline, public-decrypt the winner index and call `finalizeReveal()`.
5. Press "try to decrypt it anyway" (or "try a losing bid") as a wallet with no ACL right: the
   relayer answers `NOT_ENTITLED`.

**First wallet-driven run (2026-12-25, RFQ #10).** The owner completed create, attest, two sealed
bids, close, reveal and settlement through MetaMask on the deployed app; the third seller's bid
missed the 3-minute deadline by seconds. Transaction hashes, gas and stills are in
`evidence/live/gatec-2026-12-25/`. That run exposed three UX problems, all fixed and deployed:
the deadline lost 29 s to pre-mining confirmation (now a 60 s buffer and a fresh block read after
encryption), 3 minutes was too short (now a 5-minute minimum), and MetaMask paid 1 gwei while the
network accepts 0.1 gwei (the app now proposes 0.1 gwei, cutting cost about 10x). A reverted
transaction now decodes its custom error instead of showing only a hash.

**Second wallet-driven run (2026-12-26, RFQ #11).** With the 5-minute window, 60 s buffer and
0.1 gwei proposal live, the owner completed create, attest, three sealed bids inside the window,
close, KMS reveal and settlement through MetaMask. Bid #2 (`0xE609...CDD4`, 900 cUSDCMock, 30
days) won and was paid from escrow; buyer gas was 0.000395 tBNB at 0.1 gwei. Transaction
hashes, 12 stills and a read-only post-settlement audit (ACL truth table, public winner decrypt,
49 of 49 relayer checks) are in `evidence/live/gatec-2026-12-26/`. The main recording shows the
three bids landing, close, reveal and settlement, but no DECRYPT button was clicked. Two
follow-up owner clips in that folder show the decrypt clicks: clip 1 (`123148`, 67.3 s) has
buyer DECRYPT clicks returning `1,000 cUSDC`, `60 / 40` and `900 cUSDC`; clip 2 (`123454`,
121.1 s) has losing seller #0 decrypting their own bid (`950 cUSDC / 20 days`) and then getting
`NOT_ENTITLED` on the winning amount. Clip 2 also exposed a wallet-switch display bug: the
previous wallet's plaintext and refusal banner stayed visible after switching accounts (seller
#1, winner and buyer views after the switch are stale state, not fresh decrypts; no
wrong-wallet decrypt succeeded and no ACL was bypassed). `RfqDetail.tsx` now scopes private-view
state to the connected account, drops late async results after an account change, and only
offers `Try a losing bid` for another seller's losing bid; deployed to production and confirmed
in `prod-decrypt-fix-2026-12-26.log`. The same day, the web app was hardened against transient
testnet-relayer failures: encrypt, user decrypt and public decrypt retry twice more, and the
error message says the relayer was unavailable and nothing was sent on-chain.

**Third wallet-driven run (2026-12-26, RFQ #12, post-fix build).** On the deployed build that
includes the wallet-switch fix, the owner rotated roles: fresh buyer `0xb36C...b477` created
RFQ #12 (budget 1,000, weights 60/40, 5-minute window); sellers `0xBe48...C9a6` (950, 20 days),
`0xE609...CDD4` (980, 5 days) and `0x65D3...F227` (900, 30 days, the owner wallet) bid inside the
window; `close()` and `finalizeReveal()` (sent from the permissionless seller B wallet) settled
bid #2/winner `0x65D3...F227` at 13:28:31 UTC. On camera the seller wallets' own-bid DECRYPT
clicks returned `950 cUSDC / 20 days`, `980 cUSDC / 5 days` and `900 cUSDC / 30 days`, and the
winner's payout returned `900 cUSDC`. Wallet switches from seller A (with plaintext on screen) to
seller B, and from losing seller B to the winner, showed only the new account's ciphertext
handles and fresh DECRYPT buttons, with no stale plaintext or `NOT_ENTITLED` banner. The buyer's
DECRYPT buttons were not clicked, and the losing-seller refusal probe (`TRY TO DECRYPT IT
ANYWAY`) was offered but not clicked, so a post-fix refusal banner is not shown. Stills, full
hashes, timing caveats and a read-only post-settlement audit (ACL table, public winner index 2,
46 of 46 relayer checks) are in `evidence/live/gatec-2026-12-26-rfq12/`.

**Fourth wallet-driven run (2026-12-27, RFQ #13, external buyer address).** The buyer
`0x2983...465f` is not in the workspace and appears on chain only in the create and fund
transactions, signed by the buyer wallet. The owner reports creating the RFQ from a phone as an
independent buyer and reports fact-checks by the owner and others; the desktop capture starts
after creation, so mobile creation is attested, not on camera. The owner entered
all four bids on that desktop: `0xBe48...C9a6` (950 cUSDC, 20 days), `0xb36C...b477` (980, 5),
`0xe609...cdd4` (900, 30, winner) and `0x65D3...F227` (920, 13, the owner key), all mined
before the 07:43:35 UTC deadline; `close()` landed at 07:44:01 and `finalizeReveal()` at
07:44:34 (winner index 2, bid #2 paid from escrow). On camera the owner decrypted own bid #3
(`920 cUSDC`, `13 days`), and after settlement clicked `TRY TO DECRYPT IT ANYWAY` on the
winning amount and received the on-chain refusal `NOT_ENTITLED`; that wallet is both platform
owner and losing bidder #3, and `TRY A LOSING BID` was not clicked. No buyer, winning-seller
or bidder #0 decrypt click is shown in that desktop recording. A later owner-supplied phone
recording (`mobile-recording/`, 62.1 s, 592x1280) shows the fixed build on a portrait phone and
the connected buyer wallet `0x2983...465f` decrypting RFQ #13's budget (`1,000 cUSDC`),
scoring weights (`60 / 40`) and winning amount (`900 cUSDC`) about 9 hours after settlement;
it is a read-only post-settlement check, the buyer wallet is already connected when the
browser appears, no touch indicator is drawn, and it shows the wallet rather than the person
holding the phone (buyer independence is attested; see below). Video time runs up to about 35 s ahead of chain UTC during the bids and re-aligns
at the deadline and settlement. A reported mobile ledger overlap was fixed in `web/` (observer
ledger and ACL truth table become stacked cards at `<= 700px`, solid one-line header, bid
cards wrap inside the viewport), deployed to production (`dpl_7UrFg3RUmrYxwmto3jZjfdiU6sXD`)
and verified in headless Edge at 390x844 and 360x780 and on the phone recording (0
overflowing elements in emulation). A later hardening deployment
(`dpl_5nZwxdmCwxytu2gyY28Pfhkz5Dsm`) now serves the alias; the served CSS chunk hash is unchanged
(see [AUDIT.md](AUDIT.md)). Stills, hashes, timing notes, the read-only audit (ACL
table, public winner index 2, 55 of 55 relayer checks, re-run after the expectation update)
and mobile measurements are in `evidence/live/gatec-2026-12-27-rfq13/`.

**Owner attestation and video scope.** The agent harness that built this has no EIP-1193 wallet,
so it did not click through the wallet flows itself; the runs above were performed by the
owner. The owner states that the RFQ #13 flow worked end to end, that the buyer is an
independent party, that no video of the mobile creation is needed, and that the owner and
others fact-checked the items not shown on camera: mobile creation on a phone, buyer
independence, the seller-side decrypt and refusal steps, the end-to-end run, and active-work
timing. On camera: the post-fix losing-seller `NOT_ENTITLED` refusal click from the owner /
losing-bidder
#3 wallet and the buyer wallet `0x2983...465f` decrypting its three RFQ #13 private values on
the fixed build after settlement. Attested, not on camera: mobile creation, buyer independence,
a winning-seller post-settlement DECRYPT click, a non-owner operator, and an instrumented
active-work number. The same SDK calls those buttons wrap are exercised live
by `scripts/sotto-testnet.mjs`, `scripts/nym/rfq-e2e.mjs` and `scripts/verify-settled-rfq.mjs`.

---

## What is live on BSC testnet

| Contract              | Address                                      | Notes                                                                                      |
| --------------------- | -------------------------------------------- | ------------------------------------------------------------------------------------------ |
| `SottoRFQ(cUSDCMock)` | `0x088a1c5d93a06fe43a28dfbf3b845d34e4a842d3` | Deployment tx `0x12676248...85f1`, gas 5,629,582. Runtime 17,714 B (EIP-170 limit 24,576). |
| `SottoEscrow`         | `0x6cE3f44522c5d0800ce3F209615ffb6Dab9c3dBE` | Created inside the `SottoRFQ` constructor, so it cannot be swapped. Runtime 7,062 B.       |
| cUSDCMock             | `0xbD875FBC6048461f703691793049Da082CeF9e78` | ERC-7984 confidential token. Settlement asset.                                             |
| USDCMock              | `0xF468c93b4F9c5Fc72698d0674B7C5c61ceD124DC` | Public faucet token behind cUSDCMock; `mint` is open.                                      |

Live RFQs on that deployment:

| RFQ | Bids        | Encrypted budget | Outcome                                                                                                                                    | What it demonstrates                                                                                                                                                                                                                                                                                                                   |
| --- | ----------- | ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| #0  | 3           | 45,000 cUSDCMock | Seller C wins at 40,000. Buyer 45,000 to 5,000; C 80,900 to 120,900; losing seller A balance handle `0x0`.                                 | First full funded auction on the hardened contract: escrow, KMS funding attestation, FHE close, atomic settlement, live denials.                                                                                                                                                                                                       |
| #1  | 6 (the cap) | 45,000 cUSDCMock | Seller C wins at 40,000. Live 6-bid `close()` used 1,850,347 gas. Bid D at 46,000 was excluded by the encrypted budget gate.               | Maximum-size auction under the 20M HCU limit.                                                                                                                                                                                                                                                                                          |
| #2  | 3           | 1,000 cUSDCMock  | Seller C wins at 900. Buyer 5,000 to 4,100; C 160,900 to 161,800; losing seller handle `0x0`. 223 mixnet calls, 0 bypasses.                | GATE D: complete RFQ over the Nym mixnet, 13 of 13 checks `[ok]`, seven live `NOT_ENTITLED` denials.                                                                                                                                                                                                                                   |
| #10 | 2           | 1,000 cUSDCMock  | Seller A (`0xBe48...C9a6`) wins at 950. The third bid was mined 3 s after the 3-minute deadline and reverted.                              | First MetaMask wallet run (2026-12-25): create, attest, two bids, close, reveal, settlement; exposed lost pre-mining time and 1 gwei gas.                                                                                                                                                                                              |
| #11 | 3           | 1,000 cUSDCMock  | Seller C (`0xE609...CDD4`, bid #2) wins at 900. All three bids landed inside the 5-minute window; buyer gas 0.000395 tBNB at 0.1 gwei.     | Second MetaMask wallet run (2026-12-26) with the 60 s buffer live; close, reveal and settlement; read-only post-settlement audit, 49 of 49 relayer checks.                                                                                                                                                                             |
| #12 | 3           | 1,000 cUSDCMock  | Seller C (`0x65D3...F227`, bid #2) wins at 900. All three bids landed inside the 5-minute window (bid #2 64 s before the deadline).        | Third MetaMask wallet run (2026-12-26), first on the post-fix build: role rotation by the owner; on-camera own-bid DECRYPT clicks for all three sellers and the winner payout; clean private-view resets on observed wallet switches; read-only post-settlement audit, 46 of 46 relayer checks. Refusal probe offered but not clicked. |
| #18 | 3           | 1,000 cUSDCMock  | Seller agent (`0xFfc1...b11c`) wins at 797 (18 days). Buyer 1,506 to 709; agent 0 to 797 cUSDCMock, then withdraws 797 to public USDCMock. | Post-submission seller agent (2026-12-28): private cost model, sealed bid, ERC-8004 identity 3469 plus buyer feedback, withdrawal, over the Nym mixnet; 299 mixnet calls, 23 of 23 checks, 0 bypasses.                                                                                                                                 |

Amounts in the table come from the run logs. On chain they exist only as ciphertext handles; the
only publicly decrypted values per RFQ are the funding bit and the winner index. Tx hashes (as
recorded by the run scripts), gas and balances: [PROOF.md](PROOF.md) section 2.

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

### Proof of funds without proof of balance

ERC-7984 safe-math moves either the full amount or zero, never a partial amount. The escrow
compares what actually moved with the requested budget (`FHE.eq`) and publishes one bit. A short
buyer is proven `Unfunded` without revealing any balance, gets no bids and no close, and cannot
touch another RFQ's escrow funds. This closes the silent-partial-deposit hole without adding a
trusted party.

### Contract surface

| Function                                                                       | Who can call it                                                                       | What it does                                                                                                                                                                   |
| ------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `createRfq(encBudget, encWPrice, encWSpeed, proof, deadline)`                  | Buyer                                                                                 | Rejects zero handles and empty proofs; stores encrypted inputs; computes the encrypted weight bound; pulls the budget into escrow; makes the funding bit publicly decryptable. |
| `attestFunding(id, handles, cleartexts, proof)`                                | Anyone, once                                                                          | Verifies the KMS proof on-chain, sets `Funded` or `Unfunded`, emits `RfqFunded` / `RfqUnfunded`.                                                                               |
| `submitBid(id, encPrice, encDays, proof)`                                      | Any seller except the buyer, once, before deadline, while `Funded` and `bidCount < 6` | Rejects zero handles and empty proofs; stores a sealed bid with its encrypted range check and grants ACL on it to its seller.                                                  |
| `close(id)`                                                                    | Anyone, once, after deadline, while `Funded` and with at least one bid                | FHE scoring, eligibility gate, argmin; makes only `winnerIdx` publicly decryptable.                                                                                            |
| `finalizeReveal(id, handles, cleartexts, proof)`                               | Anyone, once, after `close`                                                           | Verifies the winner index proof; pays the winner and refunds encrypted change, or refunds the full budget on `NO_WINNER`. Reverts on an out-of-range index.                    |
| `reclaimEmpty(id)`                                                             | Buyer only, after deadline, `Funded`, not closed, zero bids                           | Refunds the full budget and closes the RFQ with no winner.                                                                                                                     |
| `getRfq`, `getBid`, `winnerPriceHandle`, `isPriceReadable`, `isBudgetReadable` | Anyone                                                                                | Public views; the `is*Readable` views read the on-chain ACL directly.                                                                                                          |
| `SottoEscrow.getDeposit`, `fundingHandle`                                      | Anyone                                                                                | Deposit state (`None`, `Pending`, `Funded`, `Unfunded`, `Settled`) and the funding bit handle.                                                                                 |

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
in `scripts/nym/` closes that gap for the Node client.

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
rate limit, one server retry, `eth_getLogs` range cap), not the mixnet. The
mixnet guarantee is made and tested by the Node reference client in `scripts/nym/`, which drives
the same SDK and contracts. A browser build that holds the guarantee would need the mixnet
WebAssembly client in the page or a local Nym client. This boundary is stated in
[ROUTING.md](ROUTING.md) and [LIMITATIONS.md](LIMITATIONS.md). Full flow inventory, raw latency
samples and limits: [ROUTING.md](ROUTING.md).

---

## Seller agent (post-submission demo)

This is a post-submission enhancement (2026-12-28). It does not change the deployed contracts, the
web app, the four submission links or the submitted flow.

`scripts/agent/` holds a small seller agent shared by a standalone CLI and a live demo run:

- `cost-model.mjs` is a pure private pricing model:
  `cost = baseCost + (perDayCost + capitalCostPerDay) * days`,
  `target = ceil(cost * (1 + marginBps / 10000))` rounded up to whole cUSDC, and
  `price = max(target, reservePrice)`. It refuses to bid when `days > maxDays`, when the price
  would exceed `walkAwayPrice`, or when the contract bounds would be exceeded.
- `agent-core.mjs` watches funded RFQs, checks the bid window, encrypts and submits one sealed
  bid, checks settlement, decrypts its own cUSDCMock balance, withdraws to USDCMock, and keeps the
  agent key and ERC-8004 identity state in gitignored files.
- `erc8004.mjs` is an adapter stub over the canonical BSC testnet registries
  (`0x8004A818BFB912233c491871b3d84c89A494BD9e` identity,
  `0x8004B663056A597Dffe9eCcC1965A193B7388713` reputation). No custom contract was deployed.
- `sotto-agent.mjs` is the standalone CLI (`price`, `watch`, `bid`, `status`, `register`, `record`,
  `withdraw`; direct RPC or `--mixnet`). `agent-rfq-mixnet.mjs` is the live demo; `npm run agent:demo`
  wraps it in the fresh-process supervisor.

**Live run: RFQ #18, 2026-12-28.** The example private model (a repo file, not written on chain)
priced an 18-day job at 797 cUSDC for a buyer with encrypted budget 1,000 and weights 60/40.
Scripted rivals bid 950 cUSDC / 20 days (score 57,000,000,800) and 980 / 5 (score 58,800,000,200);
the agent's sealed bid scored 47,820,000,720 and won index 2. Buyer 1,506 to 709 cUSDCMock, agent 0
to 797 cUSDCMock. In the demo the buyer and scripted rivals funded their roles and the agent
reused the identity `agentId 3469` (`0xFfc1cA8576f957db64702A1471A8fc093409b11c`) registered once
beforehand with the direct-RPC CLI. Every request in the demo run itself went through the fail-closed
Nym tunnel: **299 mixnet fetch calls, 0 bypasses, 0 app sockets, 955.4 s total** including the 600 s
bid window, and **23 of 23 checks passed**. Raw evidence: `evidence/nym/agent-rfq.json` and
`evidence/nym/agent-rfq.log`; full transaction table and read-only chain check:
[PROOF.md](PROOF.md#rfq-18-seller-agent-over-the-nym-mixnet-post-submission-2026-12-28).

| Step                                           | Tx                                                                                                                                         | Result                                                                                  |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------- |
| Register agent identity (direct-RPC CLI, once) | `0x1fbfd79b63a21f927045c449d4ae91bbe149905ce53c029b3579b8231810faa3`                                                                       | `agentId 3469`, owner and agent wallet `0xFfc1...b11c`; gas 661,318                     |
| `setAgentURI` (direct-RPC CLI, once)           | `0x20a1331e8418b0d4792c7c9f60f96dab6444edbc1f215493ba8e5586c3a090ae`                                                                       | Registration file names agentId 3469 and the registry; gas 203,430                      |
| Buyer `createRfq`                              | `0x15e8dc2e542208579e9107e6bd8a30a0b84d7f0d43595037c4754b65b2df7adc`                                                                       | RFQ #18, deadline 2026-12-28T21:07:43Z; gas 1,263,888                                   |
| Owner `attestFunding`                          | `0xbe9c2ba9085fba1973e05eba6490f4aa036a339fdff10b2c3a1e65faef013151`                                                                       | Funding bit `true`; gas 398,473                                                         |
| Scripted seller A / B bids                     | `0x657107ce1d218983927a04f294954b519f0be86b216b4a4f9a5f417915367b00`, `0x47e5bf2ed0819b6ae6933d4ce18b55163f5628ce1fbfcaf83bd71453546e1885` | Sealed, 950 / 20 d and 980 / 5 d                                                        |
| Agent `submitBid`                              | `0xebadf8ab89c49998a2f3b348fd7e445ff17135cd2150a699592d8df2242a96c2`                                                                       | Sealed bid index 2, 797 cUSDC / 18 d; gas 693,081                                       |
| Owner `close`                                  | `0xe71c0a52abbbc6b6cd07e3394bdaa81c77dbce18b45fdc5d6532c0dc062228a8`                                                                       | Winner index handle for 3 sealed bids; gas 1,046,558                                    |
| Owner `finalizeReveal`                         | `0xa556c2fc574da075bc9a8fb3ea82d093094b798cd5c1e40c35e27b02855043f6`                                                                       | Winner index 2 is the agent; 797 paid, 203 refunded; gas 1,242,099                      |
| Buyer `giveFeedback` (ERC-8004)                | `0x52b0df8fd9767b171717182b3abe4daaf6d00559757c369460e2e9ceba7897c0`                                                                       | `feedbackIndex 1`, value 100, tags `sotto-rfq` / `won`; no price or amount; gas 221,174 |
| Agent `setOperator` and `unwrap`               | `0xa18c539061b5f4b7e9f852081d1f7bc2a68d75e94d9238e305b55c7285df58ea`, `0x5c39a3937e90ea9f09ec62d64306974ed77bcc4f5f67e4406fa30f18b6030e01` | 797 cUSDCMock to 797 public USDCMock; cUSDCMock left 0; the unwrap settled in one tx    |

**What stays private, what becomes public.** The winning price is readable by the buyer and the
agent only. In the run, the relayer returned `NOT_ENTITLED` for seller A, seller B and the owner
reading the winning price, for the agent reading losing bid index 0, and for the buyer and owner
reading the agent's cUSDCMock balance handle. On ERC-8004 the agentId, registration JSON, deal
count (`0` to `1`) and rating (`100`) are public; the feedback file says the volume is not disclosed
and carries no amount. The volume stays in the agent's cUSDCMock balance handle (ACL: agent only)
until the optional withdrawal, which unshields to the public USDCMock ERC-20 and therefore makes
the withdrawn 797 public from that transaction on.

**Limits of this demo (not hidden):**

- There is no delivery or fulfilment step. The demo ends at settlement, buyer feedback and
  withdrawal; Sotto's contracts have no delivery proof or dispute window.
- Because the budget and weights are encrypted, the agent prices against its own stated
  assumptions (18 days, example model), not the buyer's private weights or budget. It wins in this
  scripted three-bid scenario; it is not a claim of profitability or of winning open competition.
- The example cost model is a public repo file so the run is reproducible. Real use should keep the
  model file private and gitignored, passed with `--model` from a path outside the repo.
- ERC-8004 support is an adapter stub. Registration is a one-time setup, the mixnet demo reuses it,
  and the buyer wallet sends the feedback; the agent cannot rate itself because the registry
  rejects self-feedback. Earlier test history exists on chain (old test identity `agentId 3464`,
  RFQs #14 and #15); it is not used as evidence for this demo.
- Public mixnet setup is flaky. Before this passing run, several supervised attempts failed during
  IPR handshake timeouts; this run's tunnel came up in 9.8 s and the run finished without a process
  retry. Nine background `validator.nymtech.net` requests were refused before I/O by the fail-closed
  guard and the detector stayed clean. This is one passing run, not a reliability benchmark.
- Relayer and encrypt calls over the public mixnet take tens of seconds: this run encrypted the
  three buyer/rival inputs in 116.9 s and the agent's quote, encryption and bid in 59.2 s.

---

## Repository layout

```
contracts/
  SottoRFQ.sol            sealed-bid auction, FHE scoring, range checks, funding attestation, reveal, reclaim
  SottoEscrow.sol         vault created by SottoRFQ: deposit, KMS-checked funding bit, atomic settlement
  mocks/                  MockConfidentialUSD, test-only ERC-7984 mock with safe-math semantics
test/                     27 Hardhat tests: FHECounter (3), SottoRFQ (15), SottoEscrow (9)
scripts/
  sotto-testnet.mjs       full live funded auction on BSC testnet (3 to 6 bids)
  spike.mjs               Gate A: FHECounter encrypt, increment, decrypt
  token-spike.mjs         USDCMock mint, shield to cUSDCMock, confidential transfer, decrypt checks
  export-web-abi.mjs      regenerates web/src/lib/abi.ts from Hardhat artifacts
  artifact-size.mjs       runtime bytecode sizes against EIP-170
  nym/                    Nym mixnet reference client, bypass detector, key fetch, latency, GATE D
  agent/                  seller agent: private cost model, shared core, ERC-8004 stub, CLI, mixnet demo
web/                      Next.js 16 app: /, /buyer, /seller, /observer, /rfq/[id], /api/rpc, /api/sepolia
evidence/nym/             raw logs and JSON behind every Nym number in ROUTING.md (incl. agent-rfq.*)
evidence/live/            live testnet run logs for RFQ #0 and #1
ROUTING.md                Nym flow inventory, bypass detector, IP diff, latency, key fetch, GATE D, limits
ARCHITECTURE.md           contracts, clients, lifecycle, ACL table
PRIVACY.md                disclosure matrix and every decryption right
THREAT_MODEL.md           adversaries, what each learns, contract attacks and mitigations
SECURITY.md               invariants, design controls, scope, reporting
PROOF.md                  every claim mapped to a test, a live transaction or a saved log
LIMITATIONS.md            what still leaks and what is not solved
STATUS.md                 build log and live evidence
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

The app has no database, no accounts and no custodian: static pages, one dynamic route
(`/rfq/[id]`) and two read-only route handlers (`/api/rpc`, `/api/sepolia`). `COOP: same-origin`
and `COEP: require-corp` headers are set in `next.config.ts` for the SDK's WASM crypto, alongside
`X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy` and a `frame-ancestors 'none'` CSP;
`X-Powered-By` is disabled. More detail: [web/README.md](web/README.md).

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

### Seller agent scripts (post-submission)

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

| Check                                                                   | Result                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | Evidence                                                                                   |
| ----------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| Live judge check                                                        | 50 of 50 checks pass, no wallet                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | `npm run judge`                                                                            |
| Leak Lens                                                               | NaiveRFQ logs reconstruct 9 of 9 secret values; Sotto public state 0 of 9                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | `npm run leak-lens`, `evidence/leak-lens/report.md`                                        |
| Contract tests                                                          | 27 passing: FHECounter 3, SottoRFQ 15, SottoEscrow 9                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | `npm test`                                                                                 |
| HCU estimates                                                           | 6-bid `close()` 11,004,256 HCU / depth 2,114,000; settlement 1,334,096 HCU / depth 586,000                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | test output, PROOF.md section 1                                                            |
| Type checks                                                             | root and web clean                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | `npm run build:ts`, `npm run web:typecheck`                                                |
| Lint                                                                    | eslint and Prettier clean on the Hardhat code, docs and evidence                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | `npm run lint`                                                                             |
| Web build                                                               | `next build` clean: `/`, `/buyer`, `/seller`, `/observer`, `/rfq/[id]`, `/api/rpc`, `/api/sepolia`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | PROOF.md section 3                                                                         |
| Browser check                                                           | `/`, `/observer`, `/rfq/1` render live chain data with zero console errors; ACL table fits without horizontal scroll                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | PROOF.md section 3                                                                         |
| Live auctions                                                           | RFQ #0 (3 bids), #1 (6 bids), #2 (3 bids over the mixnet) funded, closed, revealed and settled                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | PROOF.md section 2, evidence/live/                                                         |
| Wallet run + post-settlement audit                                      | RFQ #11 (2026-12-26): 3 bids in a 5-minute window, settled bid #2, ACL truth table, public winner index 2, 49 of 49 relayer checks (3 bidder own-bid checks skipped: keys not in workspace)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | `evidence/live/gatec-2026-12-26/`                                                          |
| Decrypt follow-up clips + fix                                           | Buyer DECRYPT clicks return 1,000 cUSDC, 60 / 40 and 900 cUSDC; losing seller #0 decrypts own bid (950 cUSDC / 20 days) then gets `NOT_ENTITLED`; pre-fix wallet-switch stale-state bug fixed and deployed                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | `evidence/live/gatec-2026-12-26/` README + stills 07-12, `prod-decrypt-fix-2026-12-26.log` |
| Post-fix wallet run + audit                                             | RFQ #12 (2026-12-26): 3 bids in a 5-minute window, settled bid #2, on-camera own-bid DECRYPT clicks (950 / 20d, 980 / 5d, 900 / 30d) and winner payout 900 cUSDC, clean private-view resets on observed wallet switches, ACL table, public winner index 2, 46 of 46 relayer checks; refusal probe offered but not clicked                                                                                                                                                                                                                                                                                                                                                                                            | `evidence/live/gatec-2026-12-26-rfq12/`                                                    |
| External-buyer run, refusal click, mobile fix + phone recording + audit | RFQ #13 (2026-12-27): buyer `0x2983...465f` only in create/fund txs (mobile creation reported, not recorded); owner entered 4 sealed bids inside the deadline; settled bid #2; on-camera own-bid decrypt (920 cUSDC / 13 days) and post-fix `NOT_ENTITLED` refusal click from the owner / losing-bidder #3 wallet; owner-supplied portrait phone recording of the fixed build showing stacked mobile layout and buyer wallet decrypting budget 1,000 cUSDC, weights 60 / 40 and winning amount 900 cUSDC; ACL table, public winner index 2, 55 of 55 relayer checks (re-run after expectation update); fix deployed (`dpl_7UrFg3RUmrYxwmto3jZjfdiU6sXD`), verified at 390x844 and 360x780 and in the phone recording | `evidence/live/gatec-2026-12-27-rfq13/`                                                    |
| Blindness                                                               | ACL views agree and the real relayer returns `NOT_ENTITLED` for owner, losing sellers, buyer on losing bids, and owner on the budget                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | PROOF.md section 2, PRIVACY.md                                                             |
| Nym offline tests                                                       | `bypass.test.mjs` 5 of 5, `fhe-key.test.mjs` 2 of 2                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | `node --test scripts/nym/bypass.test.mjs scripts/nym/fhe-key.test.mjs`                     |
| Nym live smoke test                                                     | 1 of 1, 0 bypasses, 3 mixnet calls, tunnel setup 11.8 s                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | `evidence/nym/mixnet-test.log`                                                             |
| Nym GATE D                                                              | 13 of 13 checks `[ok]`, 223 mixnet calls, 0 bypasses, 508.4 s including the 210 s bid window                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | `evidence/nym/e2e-rfq.json`, `e2e-rfq.log`                                                 |
| Seller agent over the mixnet (post-submission)                          | RFQ #18 (2026-12-28): agentId 3469 priced 797 cUSDC / 18 days, won index 2, ERC-8004 buyer feedback 100 (deal count 0 to 1), withdrew 797 to public USDCMock; 23 of 23 checks, 299 mixnet calls, 0 bypasses, 955.4 s                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | `evidence/nym/agent-rfq.json`, `agent-rfq.log`                                             |
| Agent cost model unit tests                                             | 6 passing (example price, reserve floor, walk-away ceiling, max days, rounding with margin, malformed inputs)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | `npm run test:agent`                                                                       |

**GATE C status:** active work, buyer independence, mobile creation and the seller-side steps
are owner-attested, and the owner reports that the owner and others fact-checked them. On
camera: RFQ #11 on 2026-12-26 covered three bids inside a 5-minute window, close, reveal and
settlement through MetaMask, with post-settlement read-only ACL and relayer checks; follow-up
owner clips show buyer DECRYPT clicks returning 1,000 cUSDC, 60 / 40 and 900 cUSDC, and
losing seller #0 decrypting their own bid (950 cUSDC / 20 days) then getting `NOT_ENTITLED` on
the winning amount (both clips predate the wallet-switch state fix, and clip 2's views after
switching wallets show stale plaintext and banners from earlier wallets; no wrong-wallet
decrypt succeeded); RFQ #12 shows on-camera own-bid DECRYPT clicks for all three sellers and
the winner payout, with clean private-view resets on the observed wallet switches (its
losing-seller refusal probe was offered but not clicked); RFQ #13 adds an external buyer wallet
that only signed the create and fund transactions, on-camera own-bid decrypt for the owner /
bidder #3 wallet (`920 cUSDC / 13 days`), a post-fix `NOT_ENTITLED` refusal click on the
winning amount from that same wallet, and a read-only audit of 55 of 55 checks. The owner-supplied
phone recording of the fixed build shows the mobile layout on a portrait phone and the
connected buyer wallet `0x2983...465f` decrypting RFQ #13 budget `1,000 cUSDC`, weights
`60 / 40` and winning amount `900 cUSDC` (post-settlement, about 9 hours after settlement; no
touch indicator, buyer wallet already connected, so it shows the wallet rather than the person
holding the phone). Attested, not on camera: mobile creation on a phone, buyer independence, a
winning-seller post-settlement DECRYPT click, a non-owner operator, and active-work timing
under 90 seconds (RFQ #13 chain create-to-settlement was 6 min 45 s including about 59 s
deadline wait, which is not an active-work measurement by itself). RFQ #10 on 2026-12-25
covered create, attest, two bids, close, reveal and settlement through MetaMask. The mobile
layout fix was verified in headless Edge device emulation at 390 and 360 px and on the phone
recording. Also not yet shown: mainnet deployment, an external audit, and the browser app
routing through the mixnet. The full claim-to-evidence map is
[PROOF.md](PROOF.md).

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
  ERC-8004 identities plus stake are the intended direction.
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
- **Seller agent (post-submission).** The agent demo stops at settlement, ERC-8004 feedback and
  withdrawal; there is no delivery or fulfilment step. It prices against its own assumptions
  because the buyer's budget and weights are encrypted. The example cost model is public in the
  repo; real use should keep it private. ERC-8004 is an adapter stub, the buyer wallet records
  feedback (self-feedback is rejected), and withdrawing to public USDCMock makes the amount public.
  Public mixnet setup is flaky and was retried before the passing run; earlier test identity
  `agentId 3464` and RFQs #14/#15 are prior test history, not evidence.
- **Testnet only.** No external audit. Mainnet needs an audit, a production confidential
  settlement asset with a relayer SLA, and seller identity with a bond.

Full threat model: [THREAT_MODEL.md](THREAT_MODEL.md). Invariants and scope:
[SECURITY.md](SECURITY.md). What still leaks: [LIMITATIONS.md](LIMITATIONS.md).

---

## Track fit and judging map

Sotto is submitted to both Zama and Nym with one build; the organisers confirmed in the BNB Hack
Telegram that one project can enter multiple partner tracks.

**Zama**

| What judges look for         | Where Sotto answers it                                                                                                                                                                                                                            |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Use case                     | Sealed-bid procurement where a public budget anchors every bid and public losing bids make collusion enforceable. The same contract fits agencies buying on-chain work and agents buying services. See [Why Sotto exists](#why-sotto-exists).     |
| Confidentiality design       | Encrypted budget, weights and bids; FHE scoring, budget gate and range checks; only the funding bit and winner index are public; ACL matrix and live `NOT_ENTITLED` denials. See [PRIVACY.md](PRIVACY.md) and [THREAT_MODEL.md](THREAT_MODEL.md). |
| Functionality on BSC testnet | Deployed `SottoRFQ` and `SottoEscrow`, live funded auctions #0, #1 and #2, cUSDCMock settlement, a working Next.js app with buyer, seller and observer views. See [PROOF.md](PROOF.md).                                                           |
| User experience              | Sealed chips instead of raw handles, role-aware actions, one-click decrypt for entitled wallets, an observer ledger that needs no wallet, and a live ACL truth table on every RFQ.                                                                |
| Mainnet readiness            | 27 tests, clean type checks and lint, `next build`, `SECURITY.md`, `THREAT_MODEL.md`, `PRIVACY.md`, `LIMITATIONS.md`, a `LICENSE`, and reproducible scripts. No audit yet; testnet only.                                                          |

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

---

## License and credits

The repository is licensed under the BSD 3-Clause Clear License in [LICENSE](LICENSE), inherited
from the Zama FHEVM Hardhat template (`zama-ai/fhevm-hardhat-template`).

Built with Zama FHEVM (`@fhevm/solidity`, `@zama-fhe/sdk`), the Nym mixnet
(`@nymproject/mix-fetch`), viem, Hardhat 3 and Next.js. The test mock mirrors the ERC-7984
semantics of OpenZeppelin's confidential contracts. Testnet only; not audited; not financial
advice.
