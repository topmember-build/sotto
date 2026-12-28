# GATE C post-fix wallet run, 2026-12-26 (RFQ #12)

Third live wallet run on the deployed app (https://sotto-eight-iota.vercel.app), recorded by
the project owner with MetaMask after the wallet-switch private-view fix in
`web/src/components/RfqDetail.tsx` was deployed to production. The 5-minute window, the 60 s
confirmation buffer and the 0.1 gwei gas proposal were live. Three sealed bids landed before
the deadline, and the RFQ was closed, revealed and settled through the app.

The operator was still the project owner, now using a fresh buyer wallet and rotating which
wallet played which role. This is not a stranger run and active work was not instrumented.

## Source recording

- File: `C:\Users\user\Videos\Screen Recordings\Screen Recording 2026-12-26 143007.mp4`
- 680.4 s (11:20.4), 20,412 video frames, 30 fps, 1440x958, H.264 + AAC stereo, 508,457,943
  bytes, MP4 `creation_time` `2026-12-26T13:17:19Z`.
- SHA-256 `d11d92fadce038e3c1e5aa973f36fb8382d031d340495bc21fddf8ca8f7898a0`.

Video times below are elapsed seconds in the recording (frame N of the 1 fps review pass is
about video second N). Chain times are block timestamps in UTC and are reported separately
from video times; see "Timing: video clock vs chain clock" below.

## Roles in RFQ #12

| Role                 | Address                                      | Note                                                                                        |
| -------------------- | -------------------------------------------- | ------------------------------------------------------------------------------------------- |
| Buyer                | `0xb36C5b2a6c2861C92078f917B19b329c7118b477` | Fresh wallet, no prior cUSDC balance; key not in the workspace                              |
| Bidder #0 (seller A) | `0xBe4886595eE1eA280B5E835bBbD6d9D7620dC9a6` | Bid 950 cUSDC, 20 days                                                                      |
| Bidder #1 (seller B) | `0xe6090Da47f0fAbEBE79aF956dEc0De633a45cdd4` | Bid 980 cUSDC, 5 days                                                                       |
| Bidder #2 (seller C) | `0x65D3c0ceB69eC5Df8a39D053CF703148c39cF227` | Bid 900 cUSDC, 30 days; winner index 2; same key as the SottoRFQ owner (`sotto-spike/.env`) |

RFQ #12 rotated roles relative to RFQ #11: the address that was the buyer in RFQ #11
(`0x65D3...F227`) is bidder #2 and winner here, and the address that was bidder #1 in RFQ #11
(`0xb36C...B477`) is the buyer here. The buyer and the two losing-seller keys are not in the
workspace, so the post-settlement script can replay only the winner/owner key and non-party
keys.

## What the recording shows

- **t about 112 to 190, buyer `0xB36C...B477`:** confidential balance check (still 01 shows
  the RFQ form while the balance check is still running), then budget `1000` cUSDC, weights
  `60` price / `40` speed and window `5 minutes (GATE C / walkthrough)`. The button cycles
  through `ENCRYPTING IN YOUR BROWSER...`, `ESCROWING YOUR ENCRYPTED BUDGET...` and
  `PROVING FUNDS WITH THE KMS...` (t about 150 to 240). The first-time shield/setup and
  encryption occupy roughly a minute of the recording before the funding proof finishes.
- **t about 246, buyer detail page:** after a brief blank loading transition, RFQ #12 opens
  with `OPEN FOR SEALED BIDS`, `FUNDED = TRUE`, escrow `FUNDED`, private view showing the
  buyer's budget handle `0x6012b058b5...610500` and scoring-weights handle
  `0x4b96e97e6e...610500`, each with a `DECRYPT` button (still 02). The ACL table shows the
  platform owner denied, the buyer allowed on the budget, and the stranger denied. The buyer
  does not click DECRYPT in this recording.
- **Seller bids:** the operator rotates through the seller wallets and submits three sealed
  bids (seller A at t about 318, seller B at t about 394, seller C at t about 464 on the
  chain clock; the page shows `Sealed bids (3/6)` and each bid row as two ciphertext handles).
- **t about 516, seller C `0x65D3...F227` (bid #2, later winner):** own bid decrypted in the
  app to `900 cUSDC` and `30 days`, each marked `DECRYPTED BY YOU` (still 06). The actions
  panel still shows the sealed-bid confirmation notice with bid tx `0x00265c51...708a98`.
- **t about 530 to 555, seller A `0xBe48...C9a6` (bid #0):** clicks own-bid DECRYPT for price
  and delivery time; `950 cUSDC` and `20 days` appear marked `DECRYPTED BY YOU` (still 04).
  By then the deadline has passed and the action button reads `CLOSE & SCORE 3 SEALED BIDS`.
- **t about 556 to 590, wallet switch to seller B `0xE609...CDD4` (bid #1):** the private view
  resets to bid #1's ciphertext handles `0x340baba9a6...610500` (price) and
  `0xde1fb9eda8...610500` (days) with fresh `DECRYPT` buttons. Seller A's `950 cUSDC / 20 days`
  is not carried over and no banner appears (still 15). The operator clicks DECRYPT on price
  (about t 558 to 564) and delivery time (about t 576 to 586), getting `980 cUSDC` and
  `5 days`, each marked `DECRYPTED BY YOU` (still 05).
- **t about 584 to 600, close:** `CLOSE & SCORE 3 SEALED BIDS` is clicked; the button shows
  `SCORING UNDER FHE...` (still 07). At about t 600 the notice reads that `close()` scored
  every bid under FHE, only the winner index is now publicly decryptable, with tx
  `0x03c94368...3921719`. Escrow still shows `FUNDED`; the action button becomes
  `REVEAL WINNER & SETTLE`.
- **t about 610 to 634, reveal and settlement:** the reveal button is clicked; the action
  panel shows `VERIFYING KMS PROOF...` (still 08). At about t 632 to 634 the notice reads
  `Reveal finalized and settled atomically: bid #2 won, was paid from escrow, and the buyer's
encrypted change was refunded. 0x7be2254b...293d918`. The page then shows
  `SETTLED, WINNER PAID`, escrow `SETTLED`, winner `0x65D3...F227 bid #2` (still 09).
- **t about 636 to 654, losing seller B `0xE609...CDD4` still connected:** private view keeps
  seller B's own decrypted bid (`980 cUSDC`, `5 days`, `DECRYPTED BY YOU`) and now shows the
  `WINNING AMOUNT` section with the copy "Your wallet is not the buyer and not the winning
  seller. The ACL should refuse you." and the buttons `TRY TO DECRYPT IT ANYWAY` and
  `TRY A LOSING BID` (still 10). The cursor moves over the `TRY TO DECRYPT IT ANYWAY` button
  around t 643 to 644, but no click is registered: no spinner appears and no `NOT_ENTITLED`
  banner is ever shown. The refusal UI is offered, not exercised, in this take.
- **t about 655 to 670, wallet switch to winner `0x65D3...F227`:** the private view resets to
  bid #2's ciphertext handles `0x9f79c01f02...610500` and `0x9641630a65...610500` with a fresh
  `DECRYPT` button; seller B's `980 cUSDC / 5 days` and the losing-seller probe panel are
  gone (still 11). The operator clicks DECRYPT: `900 cUSDC` (price, about t 664),
  `30 days` (delivery time) and `YOU WON: AMOUNT PAID TO YOU 900 cUSDC`, each marked
  `DECRYPTED BY YOU` (still 12, about t 670).
- **t about 672 to 679, public record:** the page is scrolled through the live ACL truth
  table and "What the public learns" card (still 13), then back to the top settled record
  `RFQ #12`, `SETTLED, WINNER PAID`, winner `0x65D3...F227` marked `YOU / WINNER` (still 14).

### What this run proves

- On the deployed build containing the `RfqDetail.tsx` account-scoped private-view fix, the
  app's own DECRYPT buttons work for three different seller wallets through the Zama relayer:
  seller A own bid returns `950 cUSDC / 20 days`, seller B own bid returns `980 cUSDC / 5
days`, seller C/winner own bid returns `900 cUSDC / 30 days`, and the winner's
  `YOU WON: AMOUNT PAID TO YOU` row returns `900 cUSDC`.
- The wallet-switch stale-state bug fixed in `RfqDetail.tsx` stayed fixed on the two observed
  switches where a previous wallet had plaintext on screen:
  - seller A to seller B (after seller A had decrypted `950 cUSDC / 20 days`): the page shows
    bid #1 handles with fresh DECRYPT buttons, no leftover plaintext, no banner;
  - losing seller B to winner (after seller B had decrypted `980 cUSDC / 5 days` and was
    shown the refusal probe): the page shows bid #2 handles with a fresh DECRYPT button, no
    leftover `980 cUSDC / 5 days`, no `NOT_ENTITLED` banner.
    The earlier buyer to seller A switch (t about 258) also renders the fresh observer view
    ("Your wallet is an observer on this RFQ") with no leftover buyer budget handles (still 03).
- The full on-chain lifecycle on RFQ #12: `createRfq`, `attestFunding` (KMS funding bit
  `true`), three sealed bids inside the deadline, `close()`, KMS public decryption of the
  winner index (2), and `finalizeReveal()` settling bid #2 atomically, all initiated through
  the deployed app.

### What this recording does not show

- **No live `NOT_ENTITLED` refusal click.** Losing seller B is shown the `WINNING AMOUNT`
  probe and hovers near `TRY TO DECRYPT IT ANYWAY`, but no click, spinner or refusal banner
  appears in any reviewed frame (t 636 to 655, checked at 1 fps, 4 fps, 10 fps and frame by
  frame around t 641 to 646). The only on-camera refusal remains RFQ #11 follow-up clip 2
  (`Screen Recording 2026-12-26 123454.mp4`, pre-fix build). A post-fix on-camera refusal click
  is still open for GATE C.
- **No buyer DECRYPT click.** The buyer's `DECRYPT` buttons are visible at t about 246 but
  are not clicked. Buyer decryption of budget, weights and winning amount (`1,000 cUSDC`,
  `60 / 40`, `900 cUSDC`) is shown only in the pre-fix RFQ #11 clip 1, and verified read-only
  against RFQ #11; it is not shown in this recording. The RFQ #12 buyer key
  (`0xB36C...B477`) is not in the workspace, so the script cannot replay it here either.
- **Not a stranger operator.** The operator is the project owner. The buyer, two losing
  sellers and winner wallets are all controlled by the owner; this is a role rotation, not an
  external user.
- **No active-work measurement.** No instrumentation or stopwatch was run. Wall clock from
  `RfqCreate` mining (13:20:27Z) to `finalizeReveal` mining (13:28:31Z) was 8 min 04 s, of
  which the programmed 5-minute window plus confirmation buffer ran from creation to the
  13:26:07Z deadline and the close landed at 13:27:59Z (1 min 52 s after the deadline). None
  of this is a measurement of active work under 90 seconds.
- **No claim of continuous real-time capture.** See the timing note below.

## Timing: video clock vs chain clock

Pre-deadline video beats line up with chain timestamps if video t=0 is taken as the MP4
creation time `13:17:19Z`:

| Event        | Chain UTC | Video time if t0 = 13:17:19Z | Observed video time                                         |
| ------------ | --------- | ---------------------------- | ----------------------------------------------------------- |
| `RfqCreated` | 13:20:27  | 188 s                        | detail page loaded by about 246 s; form visible before that |
| `RfqFunded`  | 13:21:17  | 244 s                        | funding proof completes by about 244 s                      |
| Bid #0       | 13:22:37  | 318 s                        | sealed bid form/submit around 318 s                         |
| Bid #1       | 13:23:53  | 394 s                        | sealed bid form/submit around 394 s                         |
| Bid #2       | 13:25:03  | 464 s                        | bid submitted, `3/6` by 516 s; own bid decrypted at 516 s   |
| Deadline     | 13:26:07  | 528 s                        | deadline passes before close action appears                 |

After the deadline the video runs ahead of the chain clock by roughly 40 seconds:

| Event         | Chain UTC | Offset from t0 | Observed video time                                    |
| ------------- | --------- | -------------- | ------------------------------------------------------ |
| `RfqClosed`   | 13:27:59  | 640 s          | close clicked about 584 s, notice by 600 s             |
| `RfqRevealed` | 13:28:31  | 672 s          | verify shown 618 to 630 s, settled notice 632 to 634 s |

The most likely explanation is that the recorder paused or the capture has a gap during the
post-deadline wait, but this is not proven. Video times and chain UTC timestamps are therefore
reported independently above; do not read the video timeline as elapsed wall clock or as
continuous real-time capture.

## Chain timeline (BSC testnet, chain 97)

Contracts: `SottoRFQ` `0x088a1c5d93a06fe43a28dfbf3b845d34e4a842d3`, `SottoEscrow`
`0x6cE3f44522c5d0800ce3F209615ffb6Dab9c3dBE`. Public inputs typed on screen: buyer budget
1,000 cUSDCMock, weights 60/40; bids 950/20, 980/5, 900/30.

| Event                  | Block     | UTC (2026-12-26) | Transaction                                                          | Gas       | Fee (tBNB)    | From                                             |
| ---------------------- | --------- | ---------------- | -------------------------------------------------------------------- | --------- | ------------- | ------------------------------------------------ |
| `RfqCreated`           | 150733746 | 13:20:27         | `0x4609083b2e09ac4a70f43b9f0c521b1f8d774deacee863af74bcdfc4ae33ffcd` | 1,263,852 | 0.00013902372 | buyer                                            |
| `RfqFunded`            | 150733857 | 13:21:17         | `0xd5193861cdbc26c804e312630ae28777deb706bc8c5c136e3c7dbc4f926e7e5d` | 398,449   | 0.0000398449  | buyer                                            |
| Bid #0 `0xBe48...C9a6` | 150734034 | 13:22:37         | `0x1821b346392746390bad01023d10bf8ea7a659879797a6f73df2d24343ef1070` | 705,161   | 0.0000705161  | seller A                                         |
| Bid #1 `0xe609...CDD4` | 150734200 | 13:23:53         | `0xf10a34b14e84542a4583b154406e34d427c99a190434506e510562eb03d9d026` | 690,583   | 0.0000690583  | seller B                                         |
| Bid #2 `0x65D3...F227` | 150734356 | 13:25:03         | `0x00265c51bcef1d9eecdda1f6859174a88125b367d0405801b92e28a012708a98` | 693,081   | 0.0000693081  | seller C                                         |
| `RfqClosed`            | 150734744 | 13:27:59         | `0x03c94368db0e6ccbb5a44add478a28b587d71d2ec969b69f8b0cd4d7d3921719` | 1,046,558 | 0.0001046558  | seller B wallet `0xe609...CDD4` (permissionless) |
| `RfqRevealed`          | 150734816 | 13:28:31         | `0x7be2254bd55073d35b9c345f3305aa185cf76dec688197aa6ee212d78293d918` | 1,216,698 | 0.0001216698  | seller B wallet `0xe609...CDD4` (permissionless) |

`createRfq` was sent at 0.11 gwei effective gas price; `attestFunding`, all three bids, `close`
and `finalizeReveal` were sent at 0.1 gwei. Bid #2 landed 64 s before the deadline `1798291567` = `2026-12-26T13:26:07Z`. Winner index 2,
winner `0x65D3c0ceB69eC5Df8a39D053CF703148c39cF227`; escrow deposit state 4 (Settled).

## Independent read-only post-settlement verification

`node scripts/verify-settled-rfq.mjs 12 --expect-file
evidence/live/gatec-2026-12-26-rfq12/rfq12-expected.json --save --save-dir
evidence/live/gatec-2026-12-26-rfq12` ran at `2026-12-26T14:02:11.935Z`, block 150739294,
through publicnode RPC. It sends no transactions. Full output:
`post-settlement-verify-rfq12.log` and `post-settlement-verify-rfq12.json`; expected inputs
(typed on screen in the recording) are in `rfq12-expected.json`.

Public decryption: `winnerIdxHandle` returned **2**, matching on-chain `winnerIndex`.

On-chain ACL (`isBudgetReadable` / `isPriceReadable`), one row per unique address:

| Address                                                           | Role                                            | Budget | #0    | #1    | #2    |
| ----------------------------------------------------------------- | ----------------------------------------------- | ------ | ----- | ----- | ----- |
| `0x65D3...F227`                                                   | SottoRFQ owner + bidder #2 (winner), `.env` key | deny   | deny  | deny  | ALLOW |
| `0xb36C...B477`                                                   | buyer                                           | ALLOW  | deny  | deny  | ALLOW |
| `0xBe48...C9a6`                                                   | bidder #0                                       | deny   | ALLOW | deny  | deny  |
| `0xe609...CDD4`                                                   | bidder #1                                       | deny   | deny  | ALLOW | deny  |
| book buyer, book sellers A to F, random stranger, `0x0000...dEaD` | not parties                                     | deny   | deny  | deny  | deny  |

Live relayer checks through https://relayer.testnet.zama.org: **46 of 46 passed**.

- Owner/winner key `0x65D3...F227` decrypts its own bid price handle = 900,000,000 raw units
  (900 cUSDCMock), own delivery-days handle = 30, and `winnerPriceHandle` = 900,000,000 raw
  units (900 cUSDCMock; same handle as bid #2's price handle). It is denied (`NOT_ENTITLED`)
  on the budget handle and on bid #0's and bid #1's price handles.
- Owner-role checks: the owner key is bidder #2 (winner); ownership adds no reads beyond its
  bidder results above (budget denied, other bids denied, own bid and winner price handle
  allowed as winning seller).
- Every non-party local key (book buyer, book sellers A to F, random stranger) is denied
  (`NOT_ENTITLED`) on the budget handle, `winnerPriceHandle`, and all three bid price handles.
- Skipped because the keys are not in the workspace: buyer `0xb36C...B477` (budget, weights,
  winning price and denials) and bidder own-bid decrypts for #0 (`0xBe48...C9a6`) and #1
  (`0xe609...CDD4`). Their on-chain ACL rows show the expected allowances; the app-level
  own-bid decrypts for #0 and #1 are shown on camera above.

Script note: `scripts/verify-settled-rfq.mjs` was extended for this run. When the `.env` owner
key is also a bidder, the script now reports that role, checks the winning bidder's
`winnerPriceHandle`, and does not run the generic owner-denial block (which would wrongly
fail a bidder-owner); `--save-dir` selects the evidence folder.

## GATE C status after RFQ #12

- **Proven live with MetaMask on the deployed app:** create, funding attestation, three sealed
  bids inside a 5-minute window with the 60 s buffer, `close()`, KMS public decryption of the
  winner index, `finalizeReveal()` paying the winner and refunding encrypted change, settled
  record, at 0.1 gwei proposal (RFQ #10, #11, #12).
- **Proven on the post-fix build (RFQ #12):** app DECRYPT clicks for seller A own bid
  (950 cUSDC / 20 days), seller B own bid (980 cUSDC / 5 days), seller C/winner own bid
  (900 cUSDC / 30 days) and the winner payout (900 cUSDC); clean private-view resets on the
  observed wallet switches seller A to seller B and losing seller B to winner (no stale
  plaintext or banner).
- **Proven pre-fix only (RFQ #11 follow-up clips):** buyer DECRYPT clicks returning 1,000
  cUSDC, 60 / 40 and 900 cUSDC (clip 1); losing seller #0 `NOT_ENTITLED` refusal click
  (clip 2).
- **Verified read-only against RFQ #12:** public winner index 2, ACL truth table, winner/owner
  own-bid and winning-price decryptions, and denials for the owner on budget/other bids and
  for every non-party key; 46 of 46 checks passed.
- **Still open for full GATE C:** a post-fix on-camera `NOT_ENTITLED` refusal click (owner can
  re-record on RFQ #12 or a fresh RFQ); a post-fix buyer DECRYPT click (or accept the pre-fix
  clip 1 plus read-only buyer checks against RFQ #11); a stranger operator; and active work
  measured under 90 seconds excluding the programmed deadline wait (not instrumented here).
- Earlier RFQ #10 and #11 evidence stays in `evidence/live/gatec-2026-12-25/` and
  `evidence/live/gatec-2026-12-26/`.

## Stills

All stills are 1 fps review frames from the source recording (t = video seconds).

- `01-buyer-form-budget-weights.jpg` (t 124): fresh buyer `0xB36C...B477`, budget 1000,
  weights 60 / 40, window `5 minutes (GATE C / walkthrough)`, balance check running.
- `02-buyer-private-view-before-switch.jpg` (t 256): buyer private view with budget handle
  `0x6012b058b5...610500` and scoring-weights handle `0x4b96e97e6e...610500` and DECRYPT
  buttons (not clicked).
- `03-seller-a-fresh-view-after-switch.jpg` (t 258): wallet switched to seller A
  `0xBE48...C9A6`; observer private view, no leftover buyer handles.
- `04-seller-a-own-bid-decrypted.jpg` (t 550): seller A `0xBE48...C9A6` own bid decrypted:
  `950 cUSDC` and `20 days`, `DECRYPTED BY YOU`; `CLOSE & SCORE 3 SEALED BIDS`.
- `05-seller-b-own-bid-decrypted.jpg` (t 576): seller B `0xE609...CDD4` own bid decrypted:
  `980 cUSDC` and `5 days`, `DECRYPTED BY YOU`.
- `06-seller-c-own-bid-decrypted.jpg` (t 516): seller C `0x65D3...F227` (bid #2) own bid
  decrypted: `900 cUSDC` and `30 days`, `DECRYPTED BY YOU`.
- `07-closing-bids-scoring-fhe.jpg` (t 594): wallet `0xE609...CDD4`, `SCORING UNDER FHE...`
  after the close click, own bid still decrypted.
- `08-reveal-verifying-kms-proof.jpg` (t 616): `VERIFYING KMS PROOF...`, escrow still FUNDED.
- `09-settled-winner-paid.jpg` (t 640): `SETTLED, WINNER PAID`, escrow `SETTLED`,
  winner `0x65D3...F227`, bid #2, winner paid notice.
- `10-losing-seller-winning-amount-probe.jpg` (t 645): losing seller B `0xE609...CDD4` with
  own bid decrypted and the `WINNING AMOUNT` refusal panel plus `TRY TO DECRYPT IT ANYWAY` /
  `TRY A LOSING BID` buttons. No refusal banner: the button was not clicked.
- `11-winner-fresh-view-after-switch.jpg` (t 657): wallet switched to winner `0x65D3...F227`;
  settled page and private view showing bid #2 price handle `0x9f79c01f02...610500` with a
  fresh DECRYPT button; no leftover seller B plaintext or banner.
- `12-winner-private-view-decrypted.jpg` (t 670): winner private view decrypted:
  `900 cUSDC`, `30 days`, `YOU WON: AMOUNT PAID TO YOU 900 cUSDC`, all `DECRYPTED BY YOU`.
- `13-acl-truth-table-and-public-transcript.jpg` (t 672): live ACL truth table and "What the
  public learns" card on the settled RFQ #12.
- `14-final-settled-record.jpg` (t 679): top of the settled RFQ #12 record, winner
  `0x65D3...F227` marked `YOU` / `WINNER`.
- `15-seller-b-fresh-view-after-switch.jpg` (t 560): wallet switched from seller A (after
  950 cUSDC / 20 days was on screen) to seller B `0xE609...CDD4`; the private view shows bid
  #1's price handle `0x340baba9a6...610500` and days handle `0xde1fb9eda8...610500` with fresh
  DECRYPT buttons, no stale seller A plaintext and no banner.
