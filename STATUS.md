# Sotto: status (Phases 0 to 3, hardened)

_Last updated: 2026-12-26 (third owner wallet run RFQ #12 on the post-fix build: three bids in a 5-minute window, settled winner bid #2; own-bid and winner DECRYPT clicks shown on camera; wallet-switch state fix held on observed switches; read-only post-settlement audit passed 46 of 46 relayer checks; refusal probe offered but not clicked)_

## Update 2026-12-26 (later): post-fix wallet run RFQ #12

- **Third live wallet run (owner, MetaMask, deployed production build including the `RfqDetail.tsx` state fix), RFQ #12:**
  - Recording: `C:\Users\user\Videos\Screen Recordings\Screen Recording 2026-12-26 143007.mp4` (11:20.4, 20,412 frames, 1440x958, 30 fps, H.264 + AAC stereo, 508,457,943 bytes, SHA-256 `d11d92fa...f7898a0`, MP4 creation `2026-12-26T13:17:19Z`). Evidence: `evidence/live/gatec-2026-12-26-rfq12/` (README, 15 stills, `rfq12-expected.json`, `post-settlement-verify-rfq12.log` and `.json`).
  - Role rotation by the same owner: fresh buyer `0xb36C...b477` (no prior cUSDC), bidder #0 `0xBe48...C9a6` (950, 20 days), bidder #1 `0xe609...CDD4` (980, 5 days), bidder #2/winner `0x65D3...F227` (900, 30 days; the owner `.env` key and SottoRFQ owner, which was the buyer in RFQ #11).
  - `createRfq` 13:20:27Z (`0x4609083b...33ffcd`, 1,263,852 gas, 0.11 gwei effective); `attestFunding` 13:21:17Z (`0xd5193861...26e7e5d`, 398,449 gas, 0.1 gwei). Deadline `1798291567` = 13:26:07Z.
  - Bids: #0 13:22:37Z (`0x1821b346...3ef1070`, 705,161 gas); #1 13:23:53Z (`0xf10a34b1...03d9d026`, 690,583 gas); #2 13:25:03Z (`0x00265c51...12708a98`, 693,081 gas), landing 64 s before the deadline.
  - `close()` 13:27:59Z (`0x03c94368...d7d3921719`, 1,046,558 gas); `finalizeReveal()` 13:28:31Z (`0x7be2254b...78293d918`, 1,216,698 gas), both sent from the permissionless seller B wallet `0xe609...CDD4` at 0.1 gwei. KMS public decrypt returned winner index 2; escrow paid winner `0x65D3...F227` and refunded the buyer's encrypted change in the same tx; deposit `Settled` (4).
  - **What the recording shows:** buyer form 1000 / 60 / 40 and `5 minutes (GATE C / walkthrough)` (t about 124); funding proof (t about 190-240); detail page at t about 246 with buyer handles and DECRYPT buttons (not clicked). Seller C own bid decrypted `900 cUSDC / 30 days` (t about 516); seller A own bid `950 cUSDC / 20 days` (t about 530-555); switch to seller B shows bid #1 handles with fresh DECRYPT buttons (t about 560), then `980 cUSDC / 5 days` (t about 564-590). `SCORING UNDER FHE...` (t about 594), close notice (t about 600), `VERIFYING KMS PROOF...` (t about 616), settled atomically notice (t about 632-634), `SETTLED, WINNER PAID` (t about 640). Losing seller B keeps own bid and sees the `WINNING AMOUNT` probe with `TRY TO DECRYPT IT ANYWAY` / `TRY A LOSING BID` (t about 636-654); the cursor moves over the button around t about 643-644 and no click registers. Switch to the winner (t about 655-657) resets to bid #2 handles with a fresh DECRYPT button; winner decrypts `900 cUSDC`, `30 days`, `YOU WON: AMOUNT PAID TO YOU 900 cUSDC` (t about 664-670); ACL table and public transcript (t about 672); final settled record (t about 679).
  - **Stale-state fix verified on the observed switches:** seller A to seller B and losing seller B to winner both render the new account's ciphertext handles and fresh DECRYPT buttons, with no previous plaintext and no `NOT_ENTITLED` banner; buyer to seller A also renders the fresh observer view. No stale-state artifact reappeared in this take.
  - **What the recording does not show:** no `NOT_ENTITLED` refusal click (button offered, hover only); no buyer DECRYPT click (buyer budget/weights decrypts remain RFQ #11 pre-fix clip 1 plus read-only verification). The operator is still the owner; active work was not instrumented. Wall clock create to settlement was 8 min 04 s (deadline 13:26:07Z, close 1 min 52 s after the deadline, last bid 64 s before it).
  - **Timing caveat:** video and chain anchors agree before the deadline if t=0 is MP4 creation `13:17:19Z` (create about t 188, funded about t 244, bids about t 318 / 394 / 464, deadline about t 528), but after the deadline the video runs ahead of the chain by about 40 s (close complete by about t 600 vs chain 13:27:59 about t 640; settled by about t 632-634 vs chain 13:28:31 about t 672). Likely a recorder pause or capture gap during the post-deadline wait; not proven. Report video times and chain UTC independently; do not claim continuous real-time capture.
- **Read-only post-settlement audit (RFQ #12, `node scripts/verify-settled-rfq.mjs 12 --expect-file evidence/live/gatec-2026-12-26-rfq12/rfq12-expected.json --save --save-dir evidence/live/gatec-2026-12-26-rfq12`, 2026-12-26T14:02:11Z, block 150739294, no transactions sent):**
  - Public `winnerIdxHandle` decrypt returned 2, matching on-chain `winnerIndex`.
  - ACL: owner/bidder #2 `0x65D3...F227` allowed only on bid #2; buyer `0xb36C...b477` allowed on budget and bid #2; bidder #0 allowed only on bid #0; bidder #1 allowed only on bid #1; book buyer, book sellers A-F, random stranger and `0x...dEaD` denied on budget and all bids.
  - Live relayer checks: 46 of 46 passed. Owner/winner key decrypts own price handle to 900,000,000 raw units (900 cUSDCMock), own delivery days to 30 and `winnerPriceHandle` to 900,000,000 raw units; denied (`NOT_ENTITLED`) on the budget handle and bids #0/#1. All non-party keys denied on the budget, `winnerPriceHandle` and all three bid price handles.
  - Skipped: buyer `0xb36C...b477` and bidder #0/#1 own-bid decrypts (keys not in workspace; on-chain ACL rows show the expected allowances and the app own-bid decrypts for #0/#1 are in the recording).
  - `scripts/verify-settled-rfq.mjs` updated: detects when the `.env` owner key is also a bidder, checks the winning bidder's `winnerPriceHandle`, and accepts `--save-dir`. **GATE C remains partial:** a post-fix refusal click on camera, a post-fix buyer DECRYPT click (or accepting the RFQ #11 pre-fix clip 1 plus read-only buyer audit), a stranger operator, and instrumented active work under 90 s are still missing.

## Update 2026-12-26: second wallet run (RFQ #11, three bids in a 5-minute window), post-settlement audit, relayer hardening

- **Second live wallet run (owner, MetaMask, deployed app):** RFQ #11 on `0x088a1c5d...42d3`, buyer `0x65D3...F227` (same address as the SottoRFQ owner), budget 1,000 cUSDCMock, weights 60/40, window **5 minutes (GATE C / walkthrough)**. All three sealed bids landed before the deadline and the RFQ settled through the app.
  - `createRfq` 11:00:02 UTC (`0xe032bd01...87bc6`, 1,263,900 gas at 0.1 gwei); deadline `1798283134` = 11:05:34 UTC, 5 min 32 s after mining. The deadline was computed from a block read as block time + 5 min + 60 s, and the transaction was mined 28 s later, so 32 s of the 60 s buffer remained after mining and sellers had the full 5 minutes.
  - `attestFunding` 11:00:30 (`0x8266b2a4...5504`, 398,497 gas); `RfqFunded`, `FundingResolved(funded=true)`.
  - Bid #0 `0xBe48...C9a6` (price 950, days 20) 11:01:39 (`0x17d2ed3f...ba150`, 705,149 gas, 0.0000705149 tBNB); bid #1 `0xb36C...b477` (price 980, days 5) 11:02:44 (`0x2773cdde...0eba9`, 690,583 gas, 0.0000690583 tBNB); bid #2 `0xE609...CDD4` (price 900, days 30) 11:03:48 (`0x3c9f4666...515e1`, 693,105 gas, 0.0000693105 tBNB). The last bid landed 1 min 46 s before the deadline; no bid reverted.
  - `close()` 11:06:14 (`0x19814b50...dba04`, 1,046,558 gas); `finalizeReveal()` 11:06:49 (`0xf29489bd...bb67`, 1,242,123 gas): KMS public decrypt returned winner index 2, `RfqRevealed` emitted winner `0xe6090Da47f0fAbEBE79aF956dEc0De633a45cdd4` (bid #2), escrow emitted `WinnerPaid` in the same transaction, deposit `Settled` (4).
  - Buyer gas total at 0.1 gwei: 0.0003951078 tBNB (3,951,078 gas). Buyer/owner balance after the run: 0.0143641987 tBNB (nonce 139); winner balance: 0.0098961995 tBNB (nonce 5).
  - Evidence: `evidence/live/gatec-2026-12-26/` (README, 12 stills, `rfq11-expected.json`, `post-settlement-verify-rfq11.log` and `.json`); source recording `C:\Users\user\Videos\Screen Recordings\Screen Recording 2026-12-26 120756.mp4` (8:07, 1434x952, 30 fps).
  - **What the recording shows:** buyer form with 1000 / 60 / 40 and the 5-minute window, KMS funding check, all three seller bids sealed and submitted, `Sealed bids (3/6)`, `OPEN FOR SEALED BIDS`, `CLOSE & REVEAL BIDS`, `SCORING UNDER FHE...`, `VERIFYING KMS PROOF...`, `SETTLED, WINNER PAID` with winner bid #2, escrow `SETTLED`, the buyer's private-view cards with DECRYPT buttons (not clicked), and the All RFQs ledger (12 posted, 19 sealed bids, 11 funded / 10 settled).
  - **What the recording does not show:** no DECRYPT button was clicked, so there is no losing-seller `NOT_ENTITLED` refusal and no decrypted winner/buyer value on screen. The operator was the project owner, not a stranger; active work was not instrumented; wall clock from `createRfq` to settlement was 6 min 47 s, of which 1 min 46 s was the wait after the last bid until the deadline.
- **Follow-up decrypt clips (two more owner recordings, same day, pre-fix build):**
  - Clip 1 `C:\Users\user\Videos\Screen Recordings\Screen Recording 2026-12-26 123148.mp4` (67.3 s, 1418x958, 30 fps, 49,184,774 bytes, SHA-256 `ba0b2640...d172595`): buyer `0x65D3...F227` clicks DECRYPT on budget (~0:17), scoring weights (~0:27) and winning amount (~0:47); values appear as `1,000 cUSDC`, `60 / 40` and `900 cUSDC` marked `DECRYPTED BY YOU` (stills 07 and 08).
  - Clip 2 `C:\Users\user\Videos\Screen Recordings\Screen Recording 2026-12-26 123454.mp4` (121.1 s, 1424x956, 30 fps, 88,725,309 bytes, SHA-256 `8e2ff21c...a88200c`): losing seller #0 `0xBe48...C9a6` clicks DECRYPT for own bid price (~0:13) and delivery time (~0:35), getting `950 cUSDC` and `20 days` marked `DECRYPTED BY YOU`; clicks `Try to decrypt it anyway` (~0:43) and gets the banner `The on-chain ACL does not allow this wallet to decrypt that value (NOT_ENTITLED).` (~0:50) while the own bid stays decrypted (stills 09 and 10).
  - **Wallet-switch stale-state bug exposed in clip 2 (fixed and deployed):** after switching MetaMask accounts without reloading, `RfqDetail.tsx` kept the previous wallet's private-view plaintext and `NOT_ENTITLED` banner. Seller #1 `0xb36C...B477` showed seller #0's `950 cUSDC / 20 days` plus banner; winner `0xE609...CDD4` showed the same plus the buyer's `900 cUSDC`; buyer showed the prior values with the banner. No new decrypt succeeded for those wallets and no ACL was bypassed. `tryDecryptLosing` also picked the first losing bid regardless of owner (own bid for seller #0; bid #0, still denied, for seller #1). Fix: `RfqDetail.tsx` tags private-view state with the current account, hides other-account state, drops late async results on account change, resets action/notice on account change, and renders `Try a losing bid` only when another seller owns a losing bid. Deployed to production; `prod-decrypt-fix-2026-12-26.log` shows chunk `/_next/static/immutable/chunks/1038fxnr7jv57.js` contains the new string and no chunk has the old one. Clip 2 stills 11 and 12 are explicitly pre-fix stale-state evidence; a clean post-fix take is still needed.
- **Read-only post-settlement audit (`scripts/verify-settled-rfq.mjs 11 --expect-file evidence/live/gatec-2026-12-26/rfq11-expected.json --save`, 2026-12-26T11:45:54Z, block 150721174, no transactions):**
  - Public decryption: `winnerIdxHandle` returned 2, matching on-chain `winnerIndex`.
  - ACL table (`isBudgetReadable` / `isPriceReadable`), one row per unique address: buyer/owner `0x65D3...F227` budget ALLOW, bids #0/#1 deny, #2 ALLOW; bidder #0 `0xBe48...C9a6` budget deny, bid #0 ALLOW only; bidder #1 `0xb36C...b477` budget deny, bid #1 ALLOW only; bidder #2 / winner `0xE609...CDD4` budget deny, bid #2 ALLOW only; `.sotto-wallets.json` buyer, book sellers A to F, a random stranger and `0x0000...dEaD` deny on budget and all three bids.
  - Live relayer checks: 49 of 49 passed. Buyer key decrypted budget = 1,000,000,000 raw units (1,000 cUSDCMock), weight price = 60, weight speed = 40, `winnerPriceHandle` = 900,000,000 raw units (900 cUSDCMock; same handle as bid #2's price handle). Buyer key was denied (`NOT_ENTITLED`) on the winning bid's days handle and on both handles of both losing bids. Every other local key (the book buyer, book sellers A to F, a random stranger) was denied (`NOT_ENTITLED`) on the budget handle, `winnerPriceHandle` and all three bid price handles.
  - Skipped: bidder #0, #1 and #2 decrypting their own bids, because their keys are not in the workspace (`.sotto-wallets.json` holds a different buyer and six non-bidding sellers). Their on-chain ACL rows show own-bid-only access. GATE D (`evidence/nym/e2e-rfq.json`) exercised the same relayer call as buyer, winner, losing sellers and owner with 7 live denials.
- **Relayer hardening deployed:** the owner reported `Fetch https://relayer.testnet.zama.org/v2/keyurl failed!` twice on the deployed app on 2026-12-26. `web/src/lib/format.ts` now detects transient relayer failures (dropped relayer fetch, 429 or 5xx on the relayer origin, unparseable edge response) and shows a plain message that Zama's testnet relayer is unavailable or could not be reached, the call was retried automatically and nothing was sent on-chain. `web/src/lib/rfq.ts` wraps `sdk.encrypt`, `sdk.decryption.decryptValues` and `sdk.decryption.decryptPublicValues` in `withRelayerRetry` (extra delays 1.5 s and 4 s) and rethrows non-transient errors immediately. Deployed to https://sotto-eight-iota.vercel.app (`sotto-40yma0ssb`, production); the live chunk `/_next/static/immutable/chunks/32_loizcjyfln.js` contains the new message (`evidence/live/gatec-2026-12-26/prod-relayer-msg-2026-12-26.log`). No relayer error appeared during the RFQ #11 run.
- **GATE C status:** partial, stronger. Proven live with MetaMask: create, attest, three sealed bids inside the 5-minute window, close, KMS public decryption of the winner index, settlement paying the winner and refunding encrypted change, settled record and ledger list, at 0.1 gwei. Follow-up clips show buyer DECRYPT clicks returning 1,000 cUSDC / 60 / 40 / 900 cUSDC, and losing seller #0 decrypting own bid (950 cUSDC / 20 days) then getting `NOT_ENTITLED` on the winning amount. Verified read-only: post-settlement ACL, public winner index, buyer decryptions and denials. Still open: a clean post-fix take of the refusal/decrypt without stale wallet-switch state, a stranger as operator, and active work measured under 90 seconds.

## Update 2026-12-25: first wallet-driven run (RFQ #10), timing and gas fixes

- **First live wallet run (owner, MetaMask, deployed app):** RFQ #10 on `0x088a1c5d...42d3`, buyer `0x65D3...F227` (owner wallet, 10,000 cUSDCMock), budget 1,000, weights 60/40, 3-minute window.
  - `createRfq` 07:05:17 UTC (`0x06eb96d9...6535ec`, 1,263,888 gas), `attestFunding` 07:05:38 (`0x18392e8a...57d1`, 398,461 gas).
  - Bid #0 `0xBe48...C9a6` (price 950, days 20) 07:06:29 (`0x9951b7a9...46c69`, 705,173 gas); bid #1 `0xb36C...b477` (price 980, days 5) 07:07:11 (`0xbe080446...18c9b`, 690,595 gas). Deadline 07:07:48.
  - Third seller `0xE609...CDD4` encrypted 900/30; the bid was mined at 07:07:51, three seconds after the deadline, and reverted with `DeadlinePassed()` (`0x21974ac4...fe5b`, 34,490 gas); the app showed only `Transaction reverted: 0x21974ac4...`. With the 60 s buffer the deadline would have been 07:08:48 and that 07:07:51 bid would have counted.
  - `close()` 07:08:25 (`0x42069d7d...5e4ecf`, 778,630 gas); `finalizeReveal` 07:08:52 (`0x8a1d38a4...6ab307`, 1,216,710 gas); winner index 0 (`0xBe48...C9a6`) paid 950 cUSDCMock; deposit `Settled`.
  - Gas paid at 1 gwei: buyer 0.003658 tBNB, bidders 0.000705 and 0.000691 tBNB (the reverted third bid cost 0.000034 tBNB). Seller balances after the run: `0xBe48...C9a6` 0.00981, `0xb36C...b477` 0.00929, `0xE609...CDD4` 0.00997 tBNB.
  - Evidence: `evidence/live/gatec-2026-12-25/README.md` + 4 stills (`01-buyer-form.png`, `02-third-seller-encrypting.png`, `03-deadline-passed.png`, `04-settled-acl.png`); source recording `C:\Users\user\Videos\Screen Recordings\Screen Recording 2026-12-25 080917.mp4` (4:55, 1432x964).
- **What the run exposed and the fixes deployed:**
  - **Deadline lost 29 s before mining.** The buyer page computed `deadline` from a block timestamp fetched before browser encryption and MetaMask confirmation; `createRfq` was mined at 07:05:17 with deadline 07:07:48, so the 3-minute window was 2:31. Fixed: encrypt first, then read a fresh block and add a 60 s confirmation buffer.
  - **3 minutes was too short for three sellers.** The 1-minute option was removed on 2026-12-25 morning; the 3-minute option was removed after RFQ #10. Minimum and GATE C label are now 5 minutes; default 5 minutes.
  - **Gas at 1 gwei vs 0.1 gwei.** BSC testnet accepts 0.1 gwei (verified: 21,000 gas self-transfer `0xb76ab153...96b1e` paid 0.1 gwei), while MetaMask defaults to 1 gwei. The app now proposes the node gas price on mint, operator approve, createRfq, attestFunding, submitBid, close, finalizeReveal and reclaimEmpty. RFQ #10 would cost ~0.00037 tBNB for the buyer and ~0.00007 tBNB per bid. Balances after the run: owner 0.00476 tBNB, buyer 0.00048 tBNB, sellers A/B/C ~0.0008 tBNB each; at 0.1 gwei the owner covers about ten full runs.
  - **Raw revert hash.** `waitOk` now calls `explainRevert`, which replays the reverted tx with `eth_call` at the previous block and decodes the custom error (`DeadlinePassed`, `DeadlineNotReached`, `AlreadyBid`, `AuctionFull`, ...).
- **Commits:** `4ce0c5f` (3-minute option + deadline warning), `e798d30` (1-minute removed), `dd50fd6` (GATE C docs), `6ef6c18` (60 s buffer, 5-minute minimum, 0.1 gwei gas), plus the revert-decoding commit. All deployed to https://sotto-eight-iota.vercel.app.
- **GATE C status:** partial. Create, attest, two sealed bids, close, reveal and settlement are proven with a real wallet; the third bid landing and the post-settlement `NOT_ENTITLED` refusal + winner decrypt still need one recorded run (steps in `../sotto-demo-video/WALLET-WALKTHROUGH.md`).

## Update 2026-12-23: Leak Lens, live judge check, CI fix

- **Leak Lens:** `contracts/bench/NaiveRFQ.sol` (deliberately public baseline) + `scripts/leak-lens.mjs` + `npm run leak-lens`. The same three-bid auction leaked 9 of 9 secret values on NaiveRFQ and 0 of 9 on Sotto RFQ #0. Evidence: `evidence/leak-lens/report.md`, `comparison.json`. Baseline contract: `0x7c04c529d9b1dc1c338320ae05afac0b0bb7ef4e`.
- **Live judge check:** `scripts/judge.mjs` + `npm run judge`: 50 of 50 checks pass with no wallet (contract pair, RFQ #0 to #2 settled, handle identity, ACL truth table, EIP-170 sizes).
- **CI fix:** `.github/workflows/main.yml` now compiles before `lint:ts` on Unix (the old order left type-aware ESLint without generated types) and adds a `web` job for typecheck and build. Tests still 27 passing.
- **Docs and web page:** `AUDIT.md` (swarm audit findings and status), `MAINNET.md` (gas, cost, deployment checklist, gaps), Nym rubric map at the top of `ROUTING.md`, README first screen rewritten around Leak Lens and the 60-second path, and a `/leak` page in the web app with data from `web/src/data/leak-lens.json`.

**Gate A: PASSED. Gate B: PASSED (mock 11.00M HCU + live 6-bid `close()`). Token spike: PASSED. SottoEscrow + KMS-attested proof of funds: PASSED live. Hardened deployment `0x088a1c5d...42d3` (2026-12-22): funded auctions #0 (3 bids), #1 (6 bids) and #2 (3 bids over the Nym mixnet) all PASSED live; 27 tests passing. Web app: BUILT + DEPLOYED at https://sotto-eight-iota.vercel.app (3 RFQs live, ACL table fits, zero console errors). Nym: 0-bypass detector, IP diff, cold FHE key/CRS fetch, fresh 3-flow latency table, GATE D (223 mixnet calls, 13/13 checks, 0 bypasses, 7 denials) PASSED live. Demo video: 2:54.3 MP4 with narration, music and captions rendered in `../sotto-demo-video/`.**

## Update 2026-12-22: swarm audit, hardened redeploy, fresh evidence, demo video

- **Swarm audit (4 parallel reviewers: contracts, web app, Nym scripts, docs).** Confirmed and fixed:
  - **Score overflow (high, contracts).** Unbounded `deliveryDays` and weights let `wPrice * price + wSpeed * days` wrap `euint64` to 0. Fixed with encrypted range checks: `MAX_WEIGHT = 10,000`, `MAX_PRICE = 1e15`, `MAX_DAYS = 36,500` (worst-case score `1.0000000365e19 < 2^64 - 1`), stored as `paramsOk` per RFQ and `eligible` per bid; ineligible inputs can never win and resolve to `NO_WINNER` with a full refund. Tests cover the exact overflow construction.
  - **Free zero bid / empty proof (medium).** `FHE.fromExternal(0, "")` returned a plaintext zero. Fixed: zero handles and empty proofs revert `BadHandles`; `price >= 1` and `days >= 1` enforced under encryption.
  - **Escrow deposit ordering (low).** State is written before the external token call (CEI); `finalizeReveal` reordered so `revealed` is set after the index bound check.
  - **Tests:** 27 passing (FHECounter 3, SottoRFQ 15, SottoEscrow 9). 6-bid `close()` HCU 11,004,256 / depth 2,114,000; settlement 1,334,096 / 586,000.
  - **Web app:** per-RFQ remount (no decrypted values leaking across lots), no-winner copy for reclaimed RFQs, hero refusal panel labelled as illustration, buyer flow reads the id from `RfqCreated`, surfaces attest errors, uses block timestamp, never treats a failed balance decrypt as zero, separate busy states, wallet listeners detach on disconnect, input bounds match the contract, ACL table compacted to fit (no horizontal scroll), header made opaque, `/api/rpc` hardened to a read-method allowlist with 32 KiB cap and best-effort rate limit, new read-only `/api/sepolia` proxy for the SDK's KMSGeneration key check (browser no longer calls publicnode Sepolia directly).
  - **Nym scripts:** denials only count on exact `NOT_ENTITLED` (rfq-e2e, sotto-testnet, token-spike); `withTxRetry` never retries after broadcast; `createResilientFetch` no longer maps "nonce too low" to success; bypass detector marks unresolved app-phase sockets as bypasses and handles `pending` sockets (Node 26); offline bypass tests use a loopback server and exercise the real `createGuardFetch`; `warm-key.mjs` and `echo-ip.mjs` now print `[nym] TUNNEL_READY` and use the guarded fetch so `supervise.mjs` works; key fetch validates through the guard and retries the key URL; `latency.mjs` only fetches the key when `encrypt` is requested and exits nonzero on missing samples/errors; `supervise.mjs` buffers stdout for split markers; `transport.mjs` loads `.env` before reading `SEPOLIA_RPC_URL`, auto-allowlists `BSC_TESTNET_RPC_URL`, preserves Request inputs and rejects redirects to non-allowlisted hosts; probe scripts exit nonzero on bypasses.
  - **Docs/scripts:** package metadata, `artifact-size` npm script, `.env.example` (no em dash, adds `SEPOLIA_RPC_URL`), hardhat default RPC aligned to publicnode; README, PROOF, ROUTING, ARCHITECTURE, PRIVACY, THREAT_MODEL, SECURITY, LIMITATIONS corrected (6-bid cap wording, budget-probing wording, GATE D timings, drpc key-check numbers, cold-fetch throughput, evidence caveats, ACL table fixes).
- **Redeployed (BSC testnet, 2026-12-22):** `SottoRFQ(cUSDCMock)` `0x088a1c5d93a06fe43a28dfbf3b845d34e4a842d3` (deploy tx `0x12676248...85f1`, gas 5,629,582, runtime 17,714 B), `SottoEscrow` `0x6cE3F44522c5d0800ce3F209615ffb6Dab9c3dBE` (7,062 B).
- **Live evidence on the hardened contract** (`evidence/live/`, `evidence/nym/`):
  - RFQ #0: 3 bids, C wins at 40,000; `createRfq` gas 1,306,385; `close` 1,046,546; `finalizeReveal` 1,216,722. Buyer 45,000 -> 5,000; C 80,900 -> 120,900. (Finalize resumed after a seed-RPC DNS blip; `rfq0-deploy.log` + `rfq0-resume.log`.)
  - RFQ #1: 6 bids, C wins at 40,000; `createRfq` 1,263,888; **`close` 1,850,347**; `finalizeReveal` 1,216,722. Buyer 45,000 -> 5,000; C 120,900 -> 160,900.
  - RFQ #2: GATE D over the mixnet, 3 bids, C wins at 900; 223 mixnet calls, 13/13 checks, 0 bypasses, 7 live `NOT_ENTITLED` denials, 508.4 s including the 210 s bid window. Buyer 5,000 -> 4,100; C 160,900 -> 161,800. The 3 refused non-allowlisted calls are the Nym client's own background node-set refresh to `validator.nymtech.net` (URLs now logged and saved).
  - Latency (2026-12-22, 5 runs per cell, 32 mixnet calls, 0 bypasses): medians direct -> mixnet `rpc-read` 245 -> 1,029 ms, `relayer-decrypt` 3,461 -> 5,131 ms, `tx-submit` 1,227 -> 1,883 ms.
  - Live smoke test: `mixnet.test.mjs` 1/1, setup 11.8 s, 3 mixnet calls, 0 bypasses (`evidence/nym/mixnet-test.log`).
- **Demo video:** `../sotto-demo-video/Sotto-demo-3min.mp4` (2:54.3, 1920x1080, 30 fps, AAC stereo, -14.7 LUFS, 51 caption cues, synthetic neural narration via edge-tts, procedural music bed, 9 motion cards + 3 live-app camera shots). Package and rebuild steps: `../sotto-demo-video/README.md`. Not yet uploaded (human action).
- **Wallets after the runs:** owner `0x65D3...F227` 0.00709 tBNB (nonce 106); buyer `0xe31D...2b2A` 4,100 cUSDCMock and 0.00049 tBNB; seller C `0x92EE...4108` 161,800 cUSDCMock.

## Phase 3 (recorded 2026-12-20/21 on the earlier deployment)

_Note: the addresses and numbers in this section are from the 2026-12-20 deployment. The current deployment and fresh evidence are in the 2026-12-22 update above; the code and findings below still describe the client._

## Phase 3: Nym mixnet transport (`scripts/nym/`, `ROUTING.md`, evidence in `evidence/nym/`)

- **What it is:** a Node reference client in which every application-phase request goes over the Nym mixnet. `transport.mjs` arms a socket-level bypass detector, brings the smolmix tunnel up, then replaces `globalThis.fetch` with a fail-closed wrapper: allowlisted HTTPS hosts go to `mixFetch`, `data:` URLs go to the real fetch (SDK probe, no network), everything else throws `ClearnetBlockedError` before I/O. `app.transport(url)` is viem `http(url, { fetchFn: resilient, timeout: 150_000, retryCount: 0 })`. Allowlisted hosts (4): BSC testnet RPC (`BSC_TESTNET_RPC_URL`, default publicnode), Sepolia RPC (`SEPOLIA_RPC_URL`, default `sepolia.drpc.org`, for the FHE SDK's `KMSGeneration` key verification), `relayer.testnet.zama.org`, and the Zama key/CRS S3 bucket.
- **Bypass detector:** `bypass-detector.mjs` subscribes to `node:diagnostics_channel` `net.client.socket` before tunnel setup; setup endpoints are recorded, and any app-phase direct socket to anything else is a bypass. Tests: `bypass.test.mjs` 5/5 (including a planted direct RPC leak), `fhe-key.test.mjs` 2/2 (offline), `mixnet.test.mjs` 1/1 (live tunnel smoke test, 0 bypasses).
- **Evidence files:**
  - `ip-diff.txt`, `echo-ip.log`: direct IP `102.91.4.240`, mixnet exit `89.36.161.169`, changed YES.
  - `fhe-key-cold.log`: cold FHE key and CRS over the mixnet. Key URL 12.5 s, public key 33,018 B at +26.8 s, CRS 4,571,368 B in 70 ranged 64 KiB chunks at 911.6 s (4.9 KiB/s), whole run 956.9 s (about 16 minutes). Cached at `.cache/nym/fhe-key-97.{json,pub,crs}` (gitignored; verified against KMS on every use).
  - `latency.json` + `latency.md`: 5 runs per cell, 3 flows, 0 bypasses, 38 mixnet calls, tunnel setup 9.6 s, RPC `https://data-seed-prebsc-1-s1.bnbchain.org:8545`. Medians (direct -> mixnet): `rpc-read` 244 -> 1,075 ms, `relayer-decrypt` 2,781 -> 4,593 ms, `tx-submit` 1,289 -> 6,142 ms. Full samples in `ROUTING.md` section 5.
  - `encrypt` over the mixnet (documented separately because it needed a different Sepolia endpoint): with `ethereum-sepolia-rpc.publicnode.com` the SDK's 10 s key-check POSTs aborted at 10 s (4/4) and encrypt failed in 41.2 s (`encrypt-probe.log`). With `sepolia.drpc.org` the 13 `KMSGeneration` POSTs answered in 0.8 to 2.1 s and encrypt passed in 57.3 s with 0 bypasses (`encrypt-probe-drpc.log`). `sepolia.drpc.org` is now the default Sepolia host.
  - `decrypt-blocked-probe.log`: one allowed and one denied user decryption of RFQ #3's winning price over the mixnet (buyer reads 900, owner gets `NOT_ENTITLED`), 14 mixnet calls, 0 bypasses, 0 refused non-allowlisted requests.
  - `e2e-rfq.json` + `e2e-rfq.log`: **GATE D PASS**. Complete funded RFQ #3 over the mixnet: tunnel setup 15.2 s (first attempt), 229 mixnet fetch calls, 13/13 checks `[ok]`, detector CLEAN (0 bypasses, 0 app sockets, 6 sockets observed, setup endpoints `185.100.84.193:9001`, `92.39.63.14:443`), 471.8 s total including the 210 s deadline wait (261.8 s active). Txs: `createRfq` `0x860ae028...4af8` (gas 1,145,962), `attestFunding` `0xd6cff46e...8b29` (398,463), bids A `0x8e97ede2...c522`, B `0x4b357b21...6948`, C `0x652231e8...3899`, `close` `0xc128d4b8...f2f3` (919,867), `finalizeReveal` `0xb8826772...2592` (1,216,724). Winner index 2 (seller C, score 55,200; price 900). Buyer 4,000 -> 3,100 cUSDCMock, winner 80,000 -> 80,900, losing seller A balance handle `0x0`; ACL allows buyer and winner only; 6 live relayer denials all `NOT_ENTITLED`. Four parallel `sdk.encrypt` calls took 80.5 s.
- **Robustness built while running GATE D:**
  - `supervise.mjs`: spawns a script in a fresh process and retries only when `[nym] TUNNEL_READY` never prints (public tunnel setup is flaky, roughly one attempt in two fails on entry gateway/IPR connect; the smolmix WASM cannot be re-initialised in-process).
  - `createResilientFetch` in `transport.mjs`: each mixnet attempt is bounded at 40 s and retried up to 3 times through `mixFetch` to the same host; duplicate raw-tx broadcasts ("already known" / "nonce too low") map to `keccak256(rawTx)`; a caller's own abort signal is never overridden. Added after the first GATE D attempt (RFQ #2, `createRfq` `0x56e72458...0781`) attested funding on chain and then died after 2 minutes inside one unanswered viem request. RFQ #2 remains on chain funded, deadline passed, 0 bids, reclaimable by its buyer. The passing GATE D run needed 0 retries (229 calls, 1 SDK-side Sepolia key-check abort that it recovered from).
  - `encryptWithRetry` in `rfq-e2e.mjs`: encrypt is read-only client work, so a failed round trip is retried up to 3 times.
- **Recorded runs RPC:** `BSC_TESTNET_RPC_URL=https://data-seed-prebsc-1-s1.bnbchain.org:8545` (publicnode's testnet txpool was full on Dec 21 and its HTTP fetch was intermittently flaky). Default remains `https://bsc-testnet-rpc.publicnode.com`; the configured host is allowlisted automatically.
- **Hosted web app limit:** the Vercel browser showcase reads chain state through same-origin `/api/rpc`, which is a clearnet passthrough, not the mixnet. The Node reference client is the tested mixnet path. This is stated in `ROUTING.md` and `LIMITATIONS.md`.
- **Nym-track reporting:** `ROUTING.md` (transport rule, 15-row flow inventory, bypass evidence, IP diff, latency, cold key fetch, GATE D, BNB stack section, reproduce, limits), `PROOF.md`, `ARCHITECTURE.md`, `THREAT_MODEL.md`, `PRIVACY.md`, `SECURITY.md`, `LIMITATIONS.md`, `README.md`.

## Phase 2: web app (`sotto-spike/web/`, commit `d4a5fea`)

- **Live app:** https://sotto-eight-iota.vercel.app (Vercel project `topmember-builds-projects/sotto`; Next.js 16.5.3 + React 19.3.1 + viem 2.55.19 + `@zama-fhe/sdk@3.9.2`). COOP `same-origin` + COEP `require-corp` headers verified on the deployment. No database, no accounts, no custodian: static pages + `/api/rpc` (stateless JSON-RPC passthrough with 3 retries; upstream `NEXT_PUBLIC_RPC_URL` / `RPC_URL`, default `https://bsc-testnet-rpc.publicnode.com`).
- **Routes:** `/` landing (three roles, live RFQs, "who learns what" matrix, how a deal runs) · `/buyer` console (mint USDCMock → SDK `shield` → decrypt confidential balance → `setOperator(escrow)` → encrypted budget + weights + window → `createRfq` → KMS public-decrypt of the funding bit → `attestFunding` → redirect to detail; lists own RFQs) · `/seller` console (funded RFQs grouped: open for bids / deadline reached / settled / closed without a sale) · `/observer` public ledger (no wallet; counts, state, sealed budget handles, public funding bit, outcome) · `/rfq/[id]` full record (phase banner, sealed bids with ciphertext handles, escrow card incl. budget↔deposit handle identity, "your private view" decrypt-own via `sdk.decryption.decryptValues`, role-aware actions: attest / close / reveal / reclaimEmpty / bid form, "try to decrypt it anyway" surfacing relayer `NOT_ENTITLED`, live on-chain ACL truth table, "what the public learns").
- **ACL truth table verified on the deployed app (RFQ #1, read live via `isBudgetReadable`/`isPriceReadable`):** owner denied on budget + all 6 bids; buyer allowed budget + winning bid #2 only; winning seller allowed own bid #2 only; losing seller A allowed own bid #0 only; stranger denied everything.
- **Verification done:** `tsc --noEmit` clean (root + web), `next build` clean (Routes: `/api/rpc` ƒ, `/buyer` ○, `/observer` ○, `/rfq/[id]` ƒ, `/seller` ○), ESLint clean on the Hardhat code, 23/23 tests still passing. Browser (in-app Chromium, deployed URL): `/`, `/observer`, `/rfq/1` render live chain data with **zero console errors**.
- **Not verified by an agent (needs a human wallet):** the wallet-connected click paths (mint/shield/create/bid/close/reveal/private-view decrypt), the in-app browser has no EIP-1193 wallet and no direct relayer egress. The same SDK calls they wrap are the ones exercised live by `scripts/sotto-testnet.mjs`. GATE C (stranger completes buyer → 3 bids → close → decrypt in under 90 s of active work, excluding the programmed deadline wait) is still open: the buyer UI's minimum bidding window is 5 minutes, and the owner ran RFQ #10 on 2026-12-25 (create, attest, two bids, close, reveal, settle; the third bid missed the deadline), RFQ #11 on 2026-12-26 (create, attest, three bids inside the window, close, reveal, settle, post-settlement audit; follow-up clips show buyer DECRYPT clicks and losing-seller #0 own-bid decrypt + `NOT_ENTITLED` refusal, pre-fix) and RFQ #12 on 2026-12-26 after the fix (three bids inside the window, close, reveal, settle; own-bid DECRYPT clicks for sellers #0/#1/#2 and the winner payout; clean private-view resets on observed switches; read-only audit 46 of 46); see the updates above. Still missing for full GATE C: a post-fix refusal click on camera, a post-fix buyer DECRYPT click, a stranger operator and measured active work.
- **Details:** `web/README.md`; ABI generated by `scripts/export-web-abi.mjs` (`npm run abi:web`); root scripts `web:dev` / `web:build` / `web:start` / `web:typecheck`; `web/` excluded from root `tsconfig.json`, ESLint, Prettier.

## Live evidence: Phase 1 (BSC testnet, chain 97, all txs `status=success`)

**SottoRFQ(cUSDCMock) deployed at `0x11168c4ba99335c0759b386f334cd4cbf471b48f`** (tx `0xd342e717…56c2`, gas 5,431,085, the escrow creation code is embedded).
**SottoEscrow (created in the constructor) at `0xcc71Dc20D89C3f6b2F514B57CE0F53b233b55730`** · settlement asset **cUSDCMock `0xbD875FBC6048461f703691793049Da082CeF9e78`**.

### RFQ #0: funded auction with 3 bids (`node scripts/sotto-testnet.mjs`)

| Step | Tx | Gas / result |
|---|---|---|
| Buyer `USDCMock.mint(buyer, 45,000e6)` | `0xaf3ea6a2…098e` | 52,587 |
| Buyer shield 45,000 USDCMock → cUSDCMock (SDK `wrapped.shield`) | `0x66224d92…725a` | 10.2 s |
| Buyer `cUSDCMock.setOperator(escrow, uint48.max)` | `0x932b3080…44c3` | 51,234: `isOperator(buyer, escrow) == true` |
| Buyer `createRfq` (enc. budget 45,000e6, weights 60/40) | `0x370a0a80…b0d7` | 1,188,499: budget pulled into escrow; **RFQ budget handle == escrow amount handle** `0x87fb5a02…610500` |
| KMS public-decrypt of the **funding bit** (`ebool`) | (3.3 s) | **`true` → FUNDED** |
| Owner (permissionless) `attestFunding()`: `checkSignatures` on-chain | `0x40309dca…6826` | 398,415: `RfqFunded`, RFQ `funding=1`, escrow deposit `state=2 (Funded)` |
| Seller A `submitBid` (42,000 · 20 d) | `0x05206fb2…fbed` | 479,304 |
| Seller B `submitBid` (44,000 · 5 d) | `0x3bdd3a18…c8c3` | 464,726 |
| Seller C `submitBid` (40,000 · 30 d) | `0xf102db98…bc01` | 467,248 |
| Owner `close()`: FHE scoring + budget gate + argmin | `0x07f43d5d…3c5a` | 919,855 |
| KMS public-decrypt of the **winner index** only | (13.4 s) | **index 2** |
| Owner `finalizeReveal()`: proof verified, **atomic settlement in escrow** | `0x88565372…5ced` | 1,242,089: `RfqRevealed(winner=C, idx 2)` + escrow `WinnerPaid(winner=C)`; deposit `state=4 (Settled)` |

**Settlement verified under encryption (live):** buyer confidential balance after = **5,000** (45,000 − 45,000 escrowed + 5,000 change) · winner C balance = **40,000** · losing seller A balance handle = `0x0` (never paid).

### RFQ #1: 6 bids, the contract maximum (same SottoRFQ + escrow, `--sellers 6`)

| Step | Tx | Gas / result |
|---|---|---|
| Buyer mint 40,000 USDCMock → shield (5,000 → 45,000 cUSDCMock) | `0x4f631728…ce78` / `0x9f07dfa2…6408` | 52,587 / 11.5 s |
| Buyer `setOperator(escrow, uint48.max)` | `0x3cede687…a542` | 31,334 |
| Buyer `createRfq` | `0xcf35bd47…65a5` | 1,145,998: budget handle == escrow amount handle `0x3f6df9b9…610500` |
| KMS public-decrypt funding bit | (4.9 s) | **`true` → FUNDED** |
| Owner `attestFunding()` | `0x6b3a6f9c…170f` | 398,427: `RfqFunded` |
| Bids A-F (A 42k/20d · B 44k/5d · C 40k/30d · D 46k/1d · E 41k/35d · F 43k/10d) | `0x48ece4e0…68d2`, `0x064b90f8…504d`, `0xed83cf67…813f`, `0xfb744d1f…a810`, `0x1493f97b…b0e6`, `0x99578d8d…863f` | 464,738 - 479,304 each |
| Owner `close()`: **first live 6-bid close**, accepted under the 20M HCU limit | `0x82dc3f85…f4a` | **1,601,104** |
| KMS public-decrypt winner index | (14.1 s) | **index 2** (C: 2,401,200 beats E 2,461,400 · A 2,520,800 · F 2,580,400 · B 2,640,200; D 46,000 > budget 45,000 excluded by the encrypted gate) |
| Owner `finalizeReveal()` + escrow settlement | `0x934d1557…c449` | 1,216,676: `RfqRevealed(C, 2)` + `WinnerPaid(C)`; deposit `state=4 (Settled)` |

**Settlement verified under encryption (live):** buyer 45,000 → **5,000** (−45,000 escrowed + 5,000 change) · seller C 40,000 → **80,000** (received **+40,000**) · losing seller A balance handle `0x0`.

> Note: the first 6-bid invocation lost its RPC connection (`getBlock` fetch failure) during the deadline wait after all 6 bids landed. The script now retries RPC hiccups and supports `--resume <id>` (with explicit pre-auction balances + `--reveal-tx` to re-read events from the settlement receipt). RFQ #1 was closed and settled via that path; every verdict check passed.

### Blindness on the live chain (RFQ #0 and RFQ #1, ACL view + real relayer user-decrypt)

| Check | RFQ #0 | RFQ #1 |
|---|---|---|
| Winning amount readable by buyer | ALLOW: **40,000** | ALLOW: **40,000** |
| Winning amount readable by winning seller | ALLOW: **40,000** | ALLOW: **40,000** |
| Winning amount readable by escrow (the payer) | - | ALLOW (ACL only; escrow is a contract, it never decrypts) |
| Winning amount readable by owner | **DENY: `NOT_ENTITLED`** | **DENY: `NOT_ENTITLED`** |
| Winning amount readable by losing seller A | **DENY: `NOT_ENTITLED`** | **DENY: `NOT_ENTITLED`** |
| Losing bid (idx 0) readable by buyer | **DENY: `NOT_ENTITLED`** | **DENY: `NOT_ENTITLED`** |
| Losing bid (idx 0) readable by owner | **DENY: `NOT_ENTITLED`** | **DENY: `NOT_ENTITLED`** |
| Losing bid (idx 0) readable by winning seller C | **DENY: `NOT_ENTITLED`** | **DENY: `NOT_ENTITLED`** |
| Budget readable by owner | - | **DENY: `NOT_ENTITLED`** (ACL view `false`) |

**What was publicly decrypted across the whole system, live:** the funding bit (1 bit per RFQ) and the winner index. Nothing else, ever.

## Contract design (Phase 1, committed `1465c08`)

- `SottoEscrow.sol` (inherits `ZamaMultiChainConfig`, created by `SottoRFQ`'s constructor; `token` + `rfq` immutable; only the RFQ may call mutators):
  - `deposit(rfqId, buyer, amount)`: lends the token transient ACL, calls `cUSDCMock.confidentialTransferFrom(buyer, escrow, amount)` (buyer must have set the escrow as ERC-7984 operator), computes `ok = FHE.eq(transferred, amount)` (ERC-7984 safe-math moves the full amount or 0, never partial), persists + `makePubliclyDecryptable(ok)`, stores `Deposit{buyer, amount, fundingOk, state=Pending}`.
  - `markFunding(rfqId, ok)` (called by RFQ after KMS verification), `settle(rfqId, winner, winningPrice)` (pay winner, `change = FHE.sub(amount, price)`, pay buyer the change, the auction's budget gate guarantees no underflow), `refund(rfqId)` (full budget on NO_WINNER or empty RFQ). Views: `getDeposit`, `fundingHandle`.
- `SottoRFQ.sol` (constructor `SottoRFQ(IConfidentialERC20 token_)`):
  - `createRfq`: persists inputs, `FHE.allow(budget, escrow)`, `escrow.deposit(...)`: the escrow holds **the same ciphertext** the auction compares bids against.
  - `attestFunding(id, handles, cleartexts, proof)`: **permissionless**; checks handle == `escrow.fundingHandle(id)`, `FHE.checkSignatures`, decodes `bool`; `true → Funded + RfqFunded`, `false → Unfunded + RfqUnfunded` (proof-of-funds with no amount revealed; an underfunded buyer's RFQ is dead and never touches other RFQs' escrow funds). Non-replayable.
  - `submitBid` / `close` require `funding == Funded` (`RfqNotFunded`).
  - `reclaimEmpty(id)`: buyer-only, after deadline, only if `Funded && bidCount == 0 && !closed` → `escrow.refund(id)`, marks NO_WINNER.
  - `finalizeReveal`: NO_WINNER → `escrow.refund(id)`; winner → `FHE.allow(winning.price, escrow)` then `escrow.settle(...)` atomically in the same tx. ACL to buyer + winning seller unchanged (owner still denied).
  - `RfqView` adds `funding` + `fundingOkHandle`.
- `contracts/mocks/MockConfidentialUSD.sol`: test-only ERC-7984 mock mirroring OZ `@openzeppelin/confidential-contracts@0.5.3` semantics (safe-math `_update`, operators, `confidentialTransfer`/`From`) + open `mint` faucet + test-only `exposeBalance(holder, observer)`.
- Bytecode size: `SottoRFQ` runtime **16,793 B** (EIP-170 limit 24,576), `SottoEscrow` 7,062 B (`node scripts/artifact-size.mjs`).

## Local tests: 23 passing (`npm test`)

- `FHECounter`: 3 tests.
- `SottoRFQ`: 11 tests (adapted to funded RFQs: mock token + operator + attestation in `createRfq` helper).
- `SottoEscrow`: **9 tests**: budget ciphertext identity + escrow balance + outsider-balance decryption denial; operator-approval required (missing or expired → revert); permissionless attestation opens bidding + cannot replay; **underfunded buyer → proven Unfunded, no bids/close/reclaim, other buyer's escrow funds untouched**; forged cleartext + wrong handle rejected; **atomic settlement** (winner +40,000, buyer 60,000 from 100,000, escrow 0, `WinnerPaid`, deposit Settled, balances readable only by holders, blindness intact, one-shot reveal, direct escrow calls from non-RFQ rejected); NO_WINNER full refund; zero-bid `reclaimEmpty` (buyer-only, after deadline, one-shot); reclaim refused when bids exist.
- **HCU (mock):** `close()` with 6 bids = **10,704,256 HCU**, depth **2,114,000** · `finalizeReveal` + escrow settlement = **1,334,096 HCU**, depth **586,000** (limits 20,000,000 / 5,000,000). Live 6-bid `close()` succeeded (1,601,104 gas).

## Scripts

| Script | What it does | Status |
|---|---|---|
| `scripts/spike.mjs` | Gate A: FHECounter encrypt → increment → decrypt | ✅ passed live |
| `scripts/token-spike.mjs` | USDCMock mint → shield → cUSDCMock transfer → decrypt checks | ✅ passed live |
| `scripts/sotto-testnet.mjs` | Full funded auction: mint → shield → `setOperator` → `createRfq` → public-decrypt funding bit → `attestFunding` → N bids → `close` → public-decrypt winner index → `finalizeReveal` (atomic escrow settlement) → balance + ACL + live-decryption-denial checks. Flags: `--sellers 3..6`, `--reuse <addr>`, `--resume <id> [--reveal-tx <hash>] [--buyer-before N] [--winner-before N]` | ✅ passed live (3 bids, 6 bids) |
| `scripts/artifact-size.mjs` | Runtime/creation bytecode sizes vs EIP-170 | ✅ |
| `scripts/balance.mjs`, `scripts/read-count.mjs`, `scripts/probe-tokens.mjs`, `scripts/probe-wrapper.mjs` | Wallet balance, FHECounter read, token probe, ERC-1967 implementation probe | ✅ |

All live scripts call `process.exit(0)` at the end, the SDK leaves a keep-alive handle open, so Node otherwise hangs on success.

Phase 3 scripts (`scripts/nym/`): `transport.mjs` (fail-closed mixnet fetch + resilient retries + viem transport), `bypass-detector.mjs`, `bypass.test.mjs`, `fhe-key.mjs` (ranged fetch + disk cache), `fhe-key.test.mjs`, `mixnet.test.mjs`, `echo-ip.mjs`, `warm-key.mjs`, `latency.mjs`, `rfq-e2e.mjs` (GATE D), `supervise.mjs`, `encrypt-probe.mjs`, `decrypt-blocked-probe.mjs` (diagnostic: one allowed and one denied user decryption over the mixnet, 0 bypasses, 0 refused requests), `inspect-rfq.mjs` (read-only chain inspector, direct RPC), plus early probes (`probe-*.mjs`, `diag-tx.mjs`, `debug-mixnet.mjs`, `health.mjs`). See `ROUTING.md` section 9 for the reproduce commands.

## Gotchas found (live + tests)

- Official RPC `https://bsc-testnet.bnbchain.org` was unreliable/rate-limited on 2026-12-20 (returned 0 balance / HTTP failure). **Use `https://bsc-testnet-rpc.publicnode.com`** (set in `.env`, `.env.example`, scripts). Even publicnode occasionally drops a request → the live script retries `getBlock`.
- `publicnode` rejects wide `eth_getLogs` block ranges (`Invalid parameters`) → re-read events from a known tx receipt instead (resume path `--reveal-tx`).
- `decryptValues` returns **`number`** for small euint values, not `bigint`: cast with `BigInt()`.
- `sdk.decryption.decryptPublicValues` on an `ebool` returns `true`/`false` (normalize before use).
- The FHEVM mock user-decrypt helper signs with a wallet client, so it cannot decrypt **as a contract address** (e.g. the escrow's own balance). Tests use the mock token's test-only `exposeBalance(holder, observer)` to lend ACL to an observer wallet; the real cUSDCMock has no such function.
- FHE contracts that call FHE ops must inherit `ZamaMultiChainConfig` (otherwise `FHE.asEuint64`/`allowTransient` hit the zero-address ACL in tests and on-chain).
- ERC-7984 transfers require the token contract to hold ACL on the amount ciphertext → `FHE.allowTransient(amount, address(token))` before `confidentialTransfer` / `confidentialTransferFrom`.
- `USDCMock.mint(address,uint256)` is public; the escrow consumes cUSDCMock via `confidentialTransferFrom`, so the buyer sets the escrow as operator (`setOperator(escrow, uint48.max)`).
- Hardhat 3 does not auto-load `.env`: the config has a small loader.
- Solidity: an `error` and an `event` cannot share a name (`FundingResolved`).

## Wallets (testnet throwaways, gitignored state files)

- Owner/deployer: `0x65D3c0ceB69eC5Df8a39D053CF703148c39cF227`: **0.00709 tBNB** (nonce 106) after the 2026-12-22 runs; top up before heavier live runs.
- Buyer: `0xe31D258140673614EC0195b1F2d20EB12EDE2b2A`: **4,100 cUSDCMock**, 0.00049 tBNB.
- Sellers A-F: `0xCBc3…06e4`, `0xE599…F12f`, `0x92EE01D6…4108` (C, the winner, holds **161,800 cUSDCMock**), `0xa629…eDf7`, `0xf317…17E9`, `0xF23E…7572`.
- State files: `.sotto-address` (now `0x088a1c5d…42d3`), `.sotto-wallets.json` (buyer + 6 seller keys), `.spike-address`.

## Phase 0 evidence (kept for the record: old contract `0x99ff…8dac`)

- Gate A: `FHECounter` `0x7838b5cfc634520a6e1ad69dc39304acdf719bf2`; `increment` tx `0xb6a513ea…4420` (gas 327,043); count 1 → 2 via `sdk.decryptValues` (~3.4 s; first encrypt 19-34 s).
- Token spike: USDCMock mint `0xf43e…655c` → shield 1,000 cUSDCMock `0x1e12…8730` → `confidentialTransfer` 250 `0x473e…3a4` → 750 / 250; third-party decrypt denied `NOT_ENTITLED`.
- Phase 0 auction (unfunded, no escrow): RFQ #1 on `0x99ff…8dac`: `createRfq` `0x48cd…0681`, 3 bids, `close()` `0xf813…d90c` (gas 919,600), winner index 2, `finalizeReveal` `0x2c81…3cb5` (gas 449,873) → seller C; blindness denials as above.

## Next actions

1. **Phases 0 to 3 + audit hardening: DONE.** Public repo https://github.com/topmember-build/sotto; commit the 2026-12-22 audit fixes, hardened redeploy evidence, docs and video package notes, then push.
2. **Demo video: RENDERED** at `../sotto-demo-video/Sotto-demo-3min.mp4` (2:54.3, captioned, narrated, scored). Human action: review it, upload to YouTube or X, and fill the `<video>` link in `05-submission-assets.md` and the README.
3. **X thread:** 6 posts drafted in `05-submission-assets.md`; update numbers (223-call RFQ, new addresses) and post from the project account; fill `<x>`.
4. **Submission tracks: Zama + Nym.** One project in two partner tracks confirmed allowed (BNB Hack Telegram, Dec 21). Fill the HackQuest form with both tracks.
5. Human actions: GATE C full take on https://sotto-eight-iota.vercel.app with MetaMask (BSC testnet + faucet tBNB): a stranger operator, active work measured, and a clean post-fix recording showing the losing-seller `NOT_ENTITLED` refusal click (offered in RFQ #12 but not clicked) plus a buyer DECRYPT click. Owner runs RFQ #10 (Dec 25), RFQ #11 (Dec 26, plus follow-up decrypt clips) and RFQ #12 (Dec 26, post-fix own-bid/winner decrypts and clean wallet switches) cover the wallet-connected settlement and decrypt paths. Zama office hours Dec 22 passed.
6. Optional: Phase 5 `sotto-agent` + ERC-8004 adapter; Privacy Pools mainnet stretch (cut if it fails); re-record the narration with a human voice if preferred (replace `vo/vo-XX.mp3` and rerun `kit/finalize.mjs`).
