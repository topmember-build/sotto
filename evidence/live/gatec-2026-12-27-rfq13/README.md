# GATE C live run, 2026-12-27 (RFQ #13) and mobile ledger fix

Fourth live run on the deployed app (https://sotto-eight-iota.vercel.app), recorded on the
project owner's desktop. The RFQ is the first whose buyer address (`0x2983...465f`) is not in
the workspace, is not derived from any project key, and appears on chain only in the create and
funding transactions, signed by the buyer wallet. The owner reports creating it from a phone as
an independent buyer, and reports that the flow was fact-checked by the owner and others. The
desktop recording starts after creation, so the mobile creation is attested, not on camera;
no creation video is claimed as needed.

The four sealed bids were entered by the owner on the same desktop recording through four
seller wallets. The owner then closed, revealed and settled the RFQ through the app. This is
an owner-operated desktop recording, not a stranger-run video, and active work was not
instrumented on screen.

A later phone recording supplied by the owner is in `mobile-recording/` (README, 23 stills,
`source.json`). It is a 592x1280 portrait capture of the same production alias on a phone. It
shows the fixed mobile layout after the deploy, and the buyer wallet `0x2983...465f` decrypting
its RFQ #13 private view (budget `1,000 cUSDC`, weights `60 / 40`, winning amount `900 cUSDC`)
about 9 hours after settlement. It is a read-only post-settlement session, not a creation or
transaction run, and it was supplied by the owner. See "Attestation and fact-checks" below for
what is on camera versus attested.

## Source recording

- File: `C:\Users\user\Videos\Screen Recordings\Screen Recording 2026-12-27 084539.mp4`
- 422.433 s, 12,673 video frames, 30 fps, 1420x962, H.264 + AAC stereo, 313,078,017 bytes.
- SHA-256 `fbe7a62f3ea638492d7a3bff4125b943dcfe28da6ae82d343b7d12254738596d`.
- Container metadata `creation_time`: `2026-12-27T07:36:34Z`.
- File system `CreationTime` and `LastWriteTime`: `2026-12-27T07:45:39Z`.

Video times below are elapsed seconds in the recording (frame N of the 1 fps review pass is
about video second N). Chain times are block timestamps in UTC and are reported separately;
see "Timing: video clock vs chain clock".

## Roles in RFQ #13

| Role               | Address                                      | Note                                                                                                                                                                                               |
| ------------------ | -------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Buyer              | `0x298378cec837ED7cfE489d40ACc4651FdE1e465f` | Not in `.sotto-wallets.json`, `.env`, or project files; only create and fund txs on chain, signed by this wallet; owner reports independent buyer created it from a phone; attested, not on camera |
| Bidder #0          | `0xBe4886595eE1eA280B5E835bBbD6d9D7620dC9a6` | Bid 950 cUSDC, 20 days; key not in workspace                                                                                                                                                       |
| Bidder #1          | `0xb36C5b2a6c2861C92078f917B19b329c7118b477` | Bid 980 cUSDC, 5 days; key not in workspace                                                                                                                                                        |
| Bidder #2 (winner) | `0xe6090Da47f0fAbEBE79aF956dEc0De633a45cdd4` | Bid 900 cUSDC, 30 days; winner index 2; key not in workspace                                                                                                                                       |
| Bidder #3          | `0x65D3c0ceB69eC5Df8a39D053CF703148c39cF227` | Bid 920 cUSDC, 13 days; same key as the SottoRFQ owner (`sotto-spike/.env`)                                                                                                                        |

Only the bidder #3 / owner private key is in the workspace. The buyer and the other three
seller keys are not held here, so the post-settlement script cannot replay their app-level
decryptions. The owner-supplied phone recording shows the buyer wallet connected in a mobile
browser and decrypting its private view for RFQ #13.

## What the recording shows

- **t about 4, public ledger:** RFQ #13 already exists. The observer ledger (still 01) shows
  `#13`, buyer `0x2983...465f`, state `PROVING FUNDS`, `0/6` bids, sealed budget handle
  `0x3c8ed8f9c1...610500`, funding `pending`, deadline `Dec 27, 08:43:35 AM`. Wallet is
  `0xBE48...C9A6`. No create transaction, mobile screen or buyer action is shown.
- **t about 14 to 31, funding proof:** the RFQ detail page shows `Sealed bids (0/6)`, escrow
  `PENDING`, and `VERIFY PROOF OF FUNDS` under Actions (stills 02 and 03). After the click the
  escrow becomes `FUNDED`, `FUNDED = TRUE` appears with `public 1-bit KMS attestation`, and the
  bid form opens (still 04). No amount is decrypted.
- **t about 45 to 84, bid #0 (seller `0xBE48...C9A6`):** the form shows `950` cUSDC and `20`
  days, then `ENCRYPTING & SEALING...` (still 05). The notice reads `Bid sealed and submitted.
Only you can decrypt it, unless you win. 0x98dd1d43...a42669`; the row `#0 0xBe48...C9a6`
  shows only price and days ciphertext handles (still 06).
- **t about 95 to 137, bid #1 (seller `0xB36C...b477`):** fresh bid form `980` and `5`,
  `ENCRYPTING & SEALING...` (still 07), then row `#1` and notice tx
  `0xe2d66f96...d768c` (still 08).
- **t about 150 to 191, bid #2 (seller `0xE609...CDD4`):** the operator first types `40000`
  and `14`, then replaces them with `900` and `30`. `ENCRYPTING & SEALING...` is shown (still
  09), then row `#2` and notice tx `0xc1e4a3e3...172d91` (still 10). The earlier typed values
  are not submitted.
- **t about 210 to 244, bid #3 (seller `0x65D3...F227`, owner key):** the operator types `920`
  and `13`; `ENCRYPTING & SEALING...` is shown with rows `#0` to `#2` above (still 11), then
  row `#3` marked `YOU` and notice tx `0x7d6f33d4...156fd4` (still 12).
- **t about 255 to 279, owner own-bid decrypt:** with wallet `0x65D3...F227`, the owner
  clicks DECRYPT for own bid #3 price (`920 cUSDC`, `DECRYPTED BY YOU`) and delivery time
  (`13 days`, `DECRYPTED BY YOU`) (still 13). The header then shows `OPEN FOR SEALED BIDS`,
  `4/6` bids and `20s left` (still 14).
- **t about 309 to 334, deadline and close:** the page shows `DEADLINE REACHED`, `4/6` bids
  (still 15). The operator clicks close; the notice says `close()` scored the bids under FHE
  and that anyone can fetch the KMS signature for the winner index and finalize the reveal.
  The action button shows `VERIFYING KMS PROOF...` (still 16).
- **t about 334 to 361, reveal and settlement:** `VERIFYING KMS PROOF...` stays visible at
  the 1 fps samples through t about 359. At t about 360 the action button shows
  `REVEAL WINNER & SETTLE` again, and by t about 361 the page shows `SETTLED, WINNER PAID`,
  `WINNER` on row `#2 0xe609...cdd4`, escrow `SETTLED`, and `Winner paid 0xe609...cdd4; buyer
refunded budget - price (encrypted), atomically in the reveal tx` (still 17). No error banner
  appears in the 1 fps frames; the recording does not show whether the first KMS verification
  was retried or completed on the next poll.
- **t about 372 to 384, on-camera refusal click:** with wallet `0x65D3...F227` (platform owner
  and losing bidder #3), the operator clicks `TRY TO DECRYPT IT ANYWAY` on the `WINNING
AMOUNT` panel. The button shows a spinner (still 18 shows the resulting banner) and the app
  displays `The on-chain ACL does not allow this wallet to decrypt that value (NOT_ENTITLED).`
  The `TRY A LOSING BID` button is hovered but not clicked. The owner's own bid remains
  readable as `920 cUSDC` and `13 days` (`DECRYPTED BY YOU`); the winning amount stays hidden.
- **t about 392 to 421, public record:** the operator scrolls through the settled record,
  briefly opens Leak Lens (t about 402), returns to the public ledger showing `14 RFQs` and
  `26 sealed bids stored`, `13 / 12` funded / settled, and row `#13` as `SETTLED, WINNER PAID`,
  `4/6`, `winner bid #2`, outcome `0xe609...cdd4 paid from escrow` (still 20). The RFQ #13 page
  shows the live ACL truth table and "What the public learns" card: buyer allowed on budget
  and bid #2, winning seller allowed on bid #2, losing seller allowed on own bid, platform
  owner allowed only on own bid #3, stranger denied on all (still 19). No buyer, winning seller
  or losing-seller #0 decrypt click appears after settlement.

### What this run proves

- The deployed app completed the full lifecycle on RFQ #13: KMS funding-bit attestation,
  four sealed bids before the deadline, `close()` scoring under FHE, KMS public decryption of
  the winner index (`2`), and `finalizeReveal()` paying bid #2 and refunding the buyer's
  encrypted change in one transaction.
- All four bids landed before the deadline: last bid at 07:42:36Z, deadline 07:43:35Z
  (59 s margin).
- Own-bid decryption works on the deployed build for the owner / bidder #3 wallet:
  `920 cUSDC` and `13 days`, both marked `DECRYPTED BY YOU`.
- A post-fix on-camera `NOT_ENTITLED` refusal click is shown: wallet `0x65D3...F227` is
  denied the winning amount by the on-chain ACL and the app surfaces the refusal. The same
  wallet is both platform owner and losing bidder #3; it exercises the losing-bidder refusal
  path and the owner denial on the winning price. The refusal of bidder #0, a losing seller
  whose wallet is not the platform owner, is not clicked here.
- The buyer address is not in the workspace and appears only in create and funding
  transactions on chain, signed by the buyer wallet. The owner reports that an independent
  buyer created the RFQ from a phone, and the later owner-supplied phone recording shows a
  mobile browser connected to the buyer wallet and decrypting its private view. The video alone
  does not identify the person holding the phone; buyer independence rests on the owner's
  attestation and the fact-checks by others (see "Attestation and fact-checks" below).

### What this recording does not show

- **No RFQ creation or mobile screen in this desktop recording.** The recording is a 1420x962
  desktop capture and begins with RFQ #13 already created and awaiting funding. The buyer's
  mobile creation is not on video; it is attested by the owner and recorded on chain by the
  buyer-signed create and fund transactions, and no creation video is claimed as needed. The
  companion phone recording (`mobile-recording/README.md`) is a later, read-only
  post-settlement session: it shows the fixed mobile layout on a phone and the buyer wallet's
  private view with budget `1,000 cUSDC`, scoring weights `60 / 40` and winning amount
  `900 cUSDC`.
- **No buyer DECRYPT click in this desktop recording.** The buyer key is not in the workspace,
  and this recording shows only the owner / bidder #3 own-bid decrypt and refusal. The
  companion phone recording shows the buyer wallet `0x2983...465f` changing the budget,
  scoring weights and winning amount from `DECRYPT` to a spinner to `DECRYPTED BY YOU` on the
  fixed build; see `mobile-recording/README.md`. That phone recording was supplied by the
  owner and shows the buyer wallet connected and decrypting, not the person holding the phone
  (buyer independence is attested; see "Attestation and fact-checks").
- **No winning-seller DECRYPT click and no winner payout decrypt in this recording.** Bidder
  #2's key is not in the workspace. The winning price is verified read-only via the owner key's
  denial and the public winner index; the app-level seller-side steps are attested (see
  "Attestation and fact-checks").
- **No bidder #0 refusal click in this recording.** The losing-seller refusal shown is the
  owner / bidder #3 wallet. `TRY A LOSING BID` is hovered, not clicked; the remaining
  seller-side checks are attested.
- **No stranger operator on this desktop recording.** The operator of this desktop capture is
  the project owner; four seller bids and close/reveal were all performed on the owner's
  desktop. Only the buyer address is external to the workspace; its creation step is attested
  and recorded on chain, not on this desktop video.
- **No active-work stopwatch in this recording.** See the next section. Chain timestamps put
  create-to-last-bid at 4 min 47 s, and create-to-settlement at 6 min 45 s including the
  programmed deadline wait. Even excluding the deadline window, excluding the 59 s wait from
  last bid to deadline, chain time is at least 5 min 46 s, and the video clock from funding to
  last bid is about 3 min 50 s. These figures do not measure active work; the owner reports
  active-work timing was fact-checked (see "Attestation and fact-checks").
- **No continuous real-time capture proof.** See "Timing" below.

## Timing: video clock vs chain clock

The MP4 `creation_time` `07:36:34Z` is not a reliable start anchor for this file: adding the
file's 422 s duration would place the deadline near the end of the recording, but
`DEADLINE REACHED` is already on screen at video t about 309 s and settlement at about 360 s.
The file system `LastWriteTime` `07:45:39Z` minus the 422.4 s duration suggests an actual
capture start near `07:38:37Z`, which is consistent with the on-screen `20s left` at t about
279 s (deadline near t about 299 s) and the settled screen at t about 360 s.

| Event         | Chain UTC (2026-12-27) | Video time (1 fps review)                                  | Offset if capture start is 07:38:37Z |
| ------------- | ---------------------- | ---------------------------------------------------------- | ------------------------------------ |
| `RfqCreated`  | 07:37:49               | before recording starts (already in ledger at t about 4)   | before start                         |
| `RfqFunded`   | 07:38:22               | pending at t about 14, funded by t about 31                | about -15 s                          |
| Bid #0        | 07:39:21               | submitted by t about 84                                    | about -16 s                          |
| Bid #1        | 07:40:26               | submitted by t about 137                                   | about -28 s                          |
| Bid #2        | 07:41:32               | submitted by t about 191                                   | about -34 s                          |
| Bid #3        | 07:42:36               | submitted by t about 244                                   | about -35 s                          |
| Deadline      | 07:43:35               | `20s left` at about 279, `DEADLINE REACHED` at about 309   | about 0 s                            |
| `RfqClosed`   | 07:44:01               | close clicked after deadline, verifying shown by about 334 | about +7 s                           |
| `RfqRevealed` | 07:44:34               | verifying through about 359, settled at about 361          | about -6 s                           |

The offset between chain UTC and video time is not constant: the video timeline appears
compressed by up to roughly 35 seconds across the four bid submissions relative to chain
time, then lines up again at the deadline and settlement (difference of a few seconds). The
cause is not proven; it is consistent with dropped frames, a paused or edited capture, or
recorder timing. Video times and chain UTC are therefore reported independently and must not
be mapped linearly. What is proven by chain timestamps is that all four bids were mined
before the deadline.

## Chain timeline (BSC testnet, chain 97)

Contracts: `SottoRFQ` `0x088a1c5d93a06fe43a28dfbf3b845d34e4a842d3`, `SottoEscrow`
`0x6ce3f44522c5d0800ce3f209615ffb6dab9c3dbe` (checksum form
`0x6cE3f44522c5d0800ce3F209615ffb6Dab9c3dBE`).

| Event                                                               | Block     | UTC (2026-12-27) | Transaction                                                          | Gas       | Fee (tBNB)   | From                  |
| ------------------------------------------------------------------- | --------- | ---------------- | -------------------------------------------------------------------- | --------- | ------------ | --------------------- |
| `RfqCreated` + escrow `Deposited`                                   | 150879780 | 07:37:49         | `0x1d23d5cc5a53cd4d06288fc98a52714e8b693648be266c9cdba47337fd8c034c` | 1,263,900 | 0.000151668  | buyer `0x2983...465f` |
| `RfqFunded` + escrow `FundingResolved(true)`                        | 150879853 | 07:38:22         | `0x3c61f19cd8d9a088ec6a36a0611036c5f57ba66209def4291d2d01f962b3acea` | 398,485   | 0.0000478182 | buyer `0x2983...465f` |
| Bid #0 `0xBe48...C9a6`                                              | 150879984 | 07:39:21         | `0x98dd1d43c51d3b011ca8c3e89e5cfac2cb856e40f059431ac16fc38a9ca42669` | 705,149   | 0.0000705149 | bidder #0             |
| Bid #1 `0xb36C...b477`                                              | 150880128 | 07:40:26         | `0xe2d66f96dbf6a18e7ded2289835f09e02186264995420a9f51de735de36d768c` | 690,583   | 0.0000690583 | bidder #1             |
| Bid #2 `0xe609...CDD4`                                              | 150880275 | 07:41:32         | `0xc1e4a3e38333233d458c6b135dcce5cd73ab5dcd237c2ac8c953d900b8172d91` | 693,105   | 0.0000693105 | bidder #2             |
| Bid #3 `0x65D3...F227`                                              | 150880417 | 07:42:36         | `0x7d6f33d4294ec63efccdc00f51bb418f5388f486338fa6aac8f74b54dc156fd4` | 695,627   | 0.0000695627 | bidder #3 (owner key) |
| `RfqClosed`                                                         | 150880605 | 07:44:01         | `0x182867f808a57f11572f2b379a72bc74bd819fe4e4cac40ac1e347240216fadb` | 1,314,488 | 0.0001314488 | bidder #3 (owner key) |
| `RfqRevealed` + `PublicDecryptionVerified(2)` + escrow `WinnerPaid` | 150880678 | 07:44:34         | `0x6498c6bbf06072d495d1b0ca4f6467319fbdf2e7e219d8edfd0815717b7a651a` | 1,216,722 | 0.0001216722 | bidder #3 (owner key) |

`RfqCreated` and its funding tx used 0.12 gwei effective gas price; bids, close and reveal
used 0.1 gwei. Deadline `1798357415` = `2026-12-27T07:43:35Z`. Bid count 4, funding 1, closed
true, revealed true, winner index 2, winner
`0xe6090Da47f0fAbEBE79aF956dEc0De633a45cdd4`, escrow deposit state 4 (Settled). The buyer
address has no other transactions in the inspected window.

Public inputs visible on camera: bids 950/20, 980/5, 900/30, 920/13 in this desktop recording,
and budget 1000, weights 60/40 and winning amount 900 in the later phone recording's buyer
private view (`mobile-recording/README.md`). Scores are 57,800, 59,000, 55,200 and 55,720, so
bid #2 wins; this matches the on-chain winner index 2. `rfq13-expected.json` records these
on-camera values.

## Independent read-only post-settlement verification

`node scripts/verify-settled-rfq.mjs 13 --expect-file
evidence/live/gatec-2026-12-27-rfq13/rfq13-expected.json --save --save-dir
evidence/live/gatec-2026-12-27-rfq13` sends no transactions. It was first run at
`2026-12-27T08:45:56.198Z` at block 150888848, and was re-run at `2026-12-27T18:07:29.841Z`
at block 150963572 after `rfq13-expected.json` was updated with the on-camera budget, weights
and winning amount from the phone recording. Both runs gave the same result: 55 of 55 relayer
checks passed and the public winner index decrypts to 2. The saved output
(`post-settlement-verify-rfq13.log` and `.json`) is the re-run; the handles printed there match
the handles shown on the phone screen (table in `mobile-recording/README.md`).

- Public decryption of `winnerIdxHandle` returned **2**, matching on-chain `winnerIndex`.
- Relayer checks through https://relayer.testnet.zama.org: **55 of 55 passed**.
- On-chain ACL (`isBudgetReadable` / `isPriceReadable`):

| Address                                     | Role                                   | Budget | #0    | #1    | #2    | #3    |
| ------------------------------------------- | -------------------------------------- | ------ | ----- | ----- | ----- | ----- |
| `0x65D3...F227`                             | SottoRFQ owner + bidder #3, `.env` key | deny   | deny  | deny  | deny  | ALLOW |
| `0x2983...465f`                             | buyer                                  | ALLOW  | deny  | deny  | ALLOW | deny  |
| `0xBe48...C9a6`                             | bidder #0                              | deny   | ALLOW | deny  | deny  | deny  |
| `0xb36C...b477`                             | bidder #1                              | deny   | deny  | ALLOW | deny  | deny  |
| `0xe609...cdd4`                             | bidder #2 (winner)                     | deny   | deny  | deny  | ALLOW | deny  |
| book keys, random stranger, `0x0000...dEaD` | not parties                            | deny   | deny  | deny  | deny  | deny  |

- Owner / bidder #3 key `0x65D3...F227` decrypts its own bid price handle = 920,000,000 raw
  units (920 cUSDCMock) and own delivery-days handle = 13. It is denied (`NOT_ENTITLED`) on
  the budget handle, `winnerPriceHandle`, and each of bid #0, #1 and #2 price handles. This
  matches the on-camera own-bid decrypt and the on-camera refusal click.
- Every non-party key (book buyer, book sellers A to F, random stranger) is denied
  (`NOT_ENTITLED`) on the budget handle, `winnerPriceHandle`, and all four bid price handles.
- Skipped because the keys are not in the workspace: buyer `0x2983...465f` and bidders #0,
  #1, #2. Their on-chain ACL rows show the expected allowances. The buyer's app-level decrypts
  for budget, weights and winning amount are shown in the phone recording
  (`mobile-recording/README.md`); the script does not replay them.
- The phone recording shows the same handles for the budget (`0x3c8ed8f9c1...610500`),
  scoring weights (`0x0d92327ca4...610500`), winning amount (`0x8368bc9ed5...610500`) and all
  four bids' price and days, and its results (`1,000 cUSDC`, `60 / 40`, `900 cUSDC`) match the
  expectation file values used in the re-run.

## Mobile ledger bug and fix

The owner reported a ledger overlap on mobile and supplied a phone recording after the fix
(`mobile-recording/`). The pre-fix state could not be recorded on the phone because the fix was
already live; it was reproduced from the pre-fix production build in headless Edge device
emulation at 390x844 and 360x780 (deviceScaleFactor 2), and the fix was verified there and then
on the owner's phone recording. Evidence is in `mobile-fix/` (`measurements.json`, 12 PNGs, and
`prod-mobile-fix-2026-12-27.log`) and `mobile-recording/` (README, `source.json`, 23 stills).
Before screenshots are from the deployed production build before this fix
(`1038fxnr7jv57.js`). After screenshots are from both the fixed local production build
(`after-*.png`) and the fixed production deployment (`prod-*.png`), which render identically.
The fix was deployed to Vercel production (`dpl_7UrFg3RUmrYxwmto3jZjfdiU6sXD`,
`https://sotto-9wvq0bx38-topmember-builds-projects.vercel.app`, aliased to
`https://sotto-eight-iota.vercel.app`) and the production URL was re-probed at 390x844 and
360x780 after the deploy.

What was wrong in the pre-fix production build (chunk `1038fxnr7jv57.js`):

- On mobile the public ledger kept a 640 px table inside a horizontal scroller. At 390 px the
  State and Outcome columns were cut off at the right edge with no visible scroll hint
  (`before-observer-390-ledger-table-clipped.png`). Document width stayed 390 px because the
  overflow was inside the scroller, so a page-level overflow check alone misses it.
- On `/rfq/13` the single-column `.detail-grid` used `1fr` instead of `minmax(0, 1fr)`, so the
  bid cards expanded the layout to 592 px on a 390 px viewport: the sealed-bid card and handle
  chips ran off the right edge (`before-rfq13-390-bid-card-overflow.png`, 20 overflowing
  elements in the probe).
- The sticky `.site-header` used a translucent background, so scrolled page content ghosted
  through it. At 360 px the nav wrapped `04 LEAK LENS` onto two lines and the header grew to
  162 px (123 px at 390 px).
- The live ACL truth table kept `min-width: 520px` inside a scroller on mobile, cutting off
  the bid columns on the right.

What changed in `web/`:

- `web/src/app/globals.css`: sticky header background is now solid `#070708` (no
  `backdrop-filter`); mobile nav links do not wrap and use tighter padding; the `<= 1020px`
  `.detail-grid` uses `minmax(0, 1fr)`; `.bid-row`, `.bid-seller`, `.bid-handles`, `.sealed`
  and `.sealed-hash` can shrink and wrap with `min-width: 0`; at `<= 700px` the observer
  ledger table renders each RFQ as a stacked card with `data-label` headings; at `<= 700px`
  the ACL truth table renders each wallet as a card with labelled Budget and bid flag cells;
  `.matrix-foot` is now a normal block paragraph so inline code chips wrap with the text.
- `web/src/app/observer/page.tsx`: ledger cells carry `data-label` attributes for the mobile
  card layout.
- `web/src/components/AclMatrix.tsx`: Budget and bid flag cells carry `data-label`
  attributes for the mobile ACL cards.

After the fix, in headless Edge:

- 390x844 observer: header 101 px, solid `rgb(7, 7, 8)`, nav single line, ledger rows are
  cards, no element extends past the viewport, no layout overlap. The 13 clipped elements
  reported by the probe are `.sealed-hash` spans shortened with a CSS ellipsis inside their
  cards (`after-observer-390-ledger-cards.png`, `...-lower.png`).
- 390x844 `/rfq/13`: 0 overflowing elements (was 20), bid rows stack index/seller/badge over
  two full-width handle chips, ACL table renders as wallet cards
  (`after-rfq13-390-bid-card.png`, `after-rfq13-390-acl-cards-and-legend.png`).
- 360x780 `/rfq/13`: 0 overflowing elements, all five ACL flag cells per wallet visible with
  no horizontal scroll (`after-rfq13-360-acl-cards.png`).
- One to three heuristic "overlaps" remain in the probe's text-pair check for `/rfq/13`.
  They are between inline spans in the same wrapping paragraph (settlement text and the ACL
  legend); the paired PNGs show normal line wrapping, not overlapping text, and the probe
  flags them because `getBoundingClientRect` of a wrapped inline span spans both lines.

Production re-probe after deployment (https://sotto-eight-iota.vercel.app, `prod-*.png`):

- The served CSS chunk `/_next/static/immutable/chunks/40aq0rmm1lcb0.css` contains
  `attr(data-label)` twice, `#070708` nine times and no `backdrop-filter`; the pre-fix chunk
  `1038fxnr7jv57.js` is no longer referenced in the `/observer` or `/rfq/13` HTML.
- `/observer` at 390x844, scrolled to 0, 900, 2500 and 4900: 13 stacked ledger cards, document
  width 390, header 101 px solid `rgb(7, 7, 8)`, 0 overflowing elements, 0 heuristic overlaps,
  13 `.sealed-hash` ellipsis spans (same intended truncation as local).
- `/rfq/13` at 390x844, scrolled to 0, 700, 1800 and 2700: document width 390, 0 overflowing
  elements, 0 clipped elements, 0 overlaps apart from the same Settlement inline-span false
  positive; bid rows stack as cards and the ACL table renders as per-wallet cards.
- `/rfq/13` at 360x780, scrolled to 0, 1200 and 1700: document width 360, 0 overflowing
  elements, 0 clipped elements, all five ACL flag cells per wallet card visible; the three
  heuristic matches are the ACL legend inline spans, visually normal wrapped text.
- Full measurements for the local and production passes are the `afterLocal` and
  `afterProduction` sections of `mobile-fix/measurements.json`. The production PNGs hash
  identically to the local fixed-build PNGs at the same scroll offsets.

Phone recording after the deploy (`mobile-recording/README.md`):

- 592x1280 portrait phone screen capture of `https://sotto-eight-iota.vercel.app`, 62.1 s,
  SHA-256 `a932ddbb...ce1a0b7`, starting about 16 minutes after the deploy finished. It shows
  the single-line nav and solid header, the home public cards, the ledger stats and RFQ cards
  as stacked cards (14 RFQs, 26 bids, 13 / 12 funded / settled), RFQ #13 detail with four
  stacked bid cards, the private view, the ACL truth table as five per-wallet cards, the
  escrow and actions cards, the public-learns card, the footer and Leak Lens, all at phone
  width with no clipped table.
- On the same phone session the connected buyer wallet `0x2983...465f` decrypts its RFQ #13
  private view: budget `1,000 cUSDC`, scoring weights `60 / 40`, winning amount `900 cUSDC`,
  each from `DECRYPT` through a spinner to `DECRYPTED BY YOU` (stills 09 to 15 in
  `mobile-recording/`).
- Limits: no touch indicator is drawn, so the decrypt actions are evidenced by button state
  changes; the phone browser has the buyer wallet connected before the browser appears; the
  recording was supplied by the owner and shows the buyer wallet, not who holds it (buyer
  independence is attested; see "Attestation and fact-checks"); device model and OS version are
  not shown; it is a post-settlement read-only session and shows no RFQ creation, funding, bid,
  close or reveal.

## Attestation and fact-checks

The evidence in this folder is of three kinds: on-chain state read back by scripts, on-camera
video from the desktop and phone recordings, and attestation.

- **Owner attestation (2026-12-27):** the owner states that the RFQ #13 flow worked end to
  end and that a video of the mobile creation is not needed. The owner reports that the buyer
  is an independent party and that the owner and others have fact-checked every item not shown
  on camera: the mobile creation of RFQ #13, buyer independence, the seller-side decrypt and
  refusal steps, the end-to-end run, and active-work timing.
- **Third-party fact-checks:** the owner reports that others fact-checked the flow.
- **Objective evidence independent of attestation:** the buyer wallet `0x2983...465f` is not in
  the workspace; the create and fund transactions were signed by that wallet; the four bids
  were mined before the deadline; close, reveal and settlement succeeded with winner index 2;
  the settled ACL table and 55 of 55 relayer checks pass; and the phone recording shows that
  wallet decrypting budget, weights and winning amount on the fixed production build.

Labels used in this folder: **on camera** means visible in a recording; **attested** means
stated by the owner or fact-checkers and not contradicted by the on-chain or recorded evidence;
**on chain** means read back from BSC testnet. An attested fact is recorded as attested, not
as on camera.

## GATE C status after RFQ #13

- **Shown on camera in the desktop recording:** KMS funding-bit attestation; four sealed bids
  inside the deadline with each form value and submitted tx hash visible; own-bid decryption
  for owner / bidder #3 (`920 cUSDC`, `13 days`); deadline reached; close scoring under FHE;
  KMS verification and settled winner paid (bid #2, `0xe609...cdd4`); post-fix `NOT_ENTITLED`
  refusal click on the winning amount from the owner / losing bidder #3 wallet; settled public
  ledger and ACL truth table.
- **Shown on camera in the phone recording:** the fixed mobile layout on a portrait phone
  (home, ledger cards, RFQ #13 stacked bid cards, private view, ACL per-wallet cards, escrow,
  actions, Leak Lens); buyer wallet `0x2983...465f` decrypting budget `1,000 cUSDC`, weights
  `60 / 40` and winning amount `900 cUSDC` on the fixed production build for RFQ #13. The
  handles on screen match the on-chain handles in the read-only check log. This is a post-settlement,
  read-only session about 9 hours after settlement.
- **Attested (owner; owner reports fact-checked by others), not on camera:** mobile creation of
  RFQ #13 by the buyer on a phone; buyer independence; the winning-seller post-settlement
  decrypt; a non-owner operator running the buyer and seller steps end to end; and active-work
  timing under 90 seconds. The chain timestamps put create-to-settlement at 6 min 45 s including
  the programmed deadline wait (last bid 59 s before the deadline) and do not measure active
  work by themselves.
- **External buyer on chain:** the buyer address `0x2983...465f` is not in the workspace and
  has only create and fund transactions, both signed by that wallet. The phone recording shows
  a mobile browser connected to that buyer wallet and decrypting its private view.
- Earlier RFQ #10, #11 and #12 evidence remains in `evidence/live/gatec-2026-12-25/`,
  `evidence/live/gatec-2026-12-26/` and `evidence/live/gatec-2026-12-26-rfq12/`.

## Stills

Full-resolution frames extracted from the source desktop recording at the listed video seconds.
The 23 stills from the companion phone recording are listed in `mobile-recording/README.md`.

- `01-ledger-rfq13-proving-funds.jpg` (t 4): observer ledger with RFQ #13 `PROVING FUNDS`,
  0/6 bids, buyer `0x2983...465f`, budget handle, pending funding.
- `02-rfq13-detail-before-funding.jpg` (t 14): observer view before funding, `Sealed bids
(0/6)`, escrow `PENDING`, `VERIFY PROOF OF FUNDS`.
- `03-observer-verify-proof-of-funds.jpg` (t 24): `VERIFY PROOF OF FUNDS` action and budget
  ACL row (owner denied, buyer allowed, stranger denied).
- `04-funded-form-ready.jpg` (t 31): escrow `FUNDED`, `FUNDED = TRUE` public KMS attestation,
  bid form open.
- `05-bid-0-form-950-20-encrypting.jpg` (t 64): wallet `0xBE48...C9A6`, form `950` / `20`,
  `ENCRYPTING & SEALING...`.
- `06-bid-0-submitted.jpg` (t 84): `Sealed bids (1/6)`, row `#0`, tx `0x98dd1d43...a42669`.
- `07-bid-1-form-980-5-encrypting.jpg` (t 114): wallet `0xB36C...b477`, form `980` / `5`,
  `ENCRYPTING & SEALING...`.
- `08-bid-1-submitted.jpg` (t 137): `Sealed bids (2/6)`, row `#1`, tx `0xe2d66f96...d768c`.
- `09-bid-2-form-900-30-encrypting.jpg` (t 179): wallet `0xE609...CDD4`, form `900` / `30`,
  `ENCRYPTING & SEALING...`.
- `10-bid-2-submitted.jpg` (t 191): `Sealed bids (3/6)`, row `#2`, tx `0xc1e4a3e3...172d91`.
- `11-bid-3-form-920-13-encrypting.jpg` (t 229): wallet `0x65D3...F227`, form `920` / `13`,
  `ENCRYPTING & SEALING...` with rows `#0` to `#2`.
- `12-bid-3-submitted.jpg` (t 244): `Sealed bids (4/6)`, row `#3` marked `YOU`, tx
  `0x7d6f33d4...156fd4`.
- `13-owner-own-bid-decrypted.jpg` (t 269): owner private view `920 cUSDC` and `13 days`,
  both `DECRYPTED BY YOU`; `4/6` bids.
- `14-four-bids-20s-left.jpg` (t 279): header `RFQ #13`, `4/6` bids, `20s left`, four sealed
  bid rows with ciphertext handles only.
- `15-deadline-reached.jpg` (t 309): `DEADLINE REACHED`, `4/6` bids, close action offered.
- `16-close-scored-reveal-verifying-kms-proof.jpg` (t 354): close notice (`close()` scored
  the bids under FHE) and `VERIFYING KMS PROOF...`; escrow still `FUNDED`.
- `17-settled-winner-paid.jpg` (t 363): `SETTLED, WINNER PAID`, row `#2` marked `WINNER`,
  escrow `SETTLED`, winner paid notice, owner own bid still `920 cUSDC` / `13 days`.
- `18-not-entitled-refusal.jpg` (t 380): `TRY TO DECRYPT IT ANYWAY` clicked on the winning
  amount and the on-chain refusal banner: `The on-chain ACL does not allow this wallet to
decrypt that value (NOT_ENTITLED).`
- `19-acl-truth-table-settled.jpg` (t 419): full live ACL truth table on settled RFQ #13 and
  the "What the public learns" card (funding bit true, winner index #2).
- `20-ledger-rfq13-settled.jpg` (t 409): public ledger with RFQ #13 `SETTLED, WINNER PAID`,
  `4/6`, winner bid #2, outcome `0xe609...cdd4 paid from escrow`; stats `14`, `26`, `13 / 12`.
