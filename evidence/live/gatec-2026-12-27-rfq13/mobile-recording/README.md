# Phone recording, 2026-12-27: mobile layout on the fixed build and buyer decrypts on RFQ #13

Companion to the desktop run in `../README.md`. The owner supplied a second recording after the
mobile layout fix went live. It is a portrait phone screen capture of the production alias
`https://sotto-eight-iota.vercel.app` (the Vercel production deployment
`dpl_7UrFg3RUmrYxwmto3jZjfdiU6sXD` finished at `2026-12-27T16:39:14Z`). It shows the fixed mobile
layout on a phone and the buyer wallet `0x2983...465f` decrypting its private view for RFQ #13.

## Source recording

- File: `C:\Users\user\Downloads\ScreenRecording_12-27-2026 5-55-39 PM_1.mp4` (the character
  before `PM` is U+202F narrow no-break space, so a plain-space path lookup fails; match by
  wildcard or use the file name from `source.json`).
- 62.067 s, 1,654 video frames, nominal 30 fps (variable; average `24810/931` about 26.65 fps),
  592x1280, H.264 + AAC stereo 44.1 kHz, 22,588,787 bytes, bit rate 2,911,551 bit/s.
- SHA-256 `a932ddbb66c4776843fc4327230a8163080320c2dba382288bc688c36ce1a0b7`.
- Container `creation_time`: `2026-12-27T16:57:07Z`. File system `LastWriteTime`:
  `2026-12-27T17:04:37Z` (`18:04:37` local, UTC+1).
- Full ffprobe output, SHA-256, size, file times and the code-point file name are in
  `source.json`. The source video itself is not committed; the stills below are 23 frames
  extracted from it at full 592x1280 resolution.

Video times below are elapsed seconds from the start of the playable stream. Stills use `f_NNN`
for the 1 fps survey pass (frame N is about t = N - 1 s) and `p_NN` for the 2 fps detail pass
over t = 19 to 33 s (frame N is about t = 19 + (N - 1) / 2 s).

## Phone and timing

- The capture is a portrait phone screen recording (iOS-style status bar and mobile browser
  chrome, screen-recording indicator in the status bar, opening Control Center showing
  `MTN NIGERIA 3G`, 57% battery and charging, `No Home Set Up`). The exact device model and OS
  version are not in the evidence.
- The file name gives local start time 5:55:39 PM. The status bar reads 5:55 at t = 0
  (`f_001`) and is still 5:55 at t about 19.0 s (`p_01`), and reads 5:56 by t about 20.0 s
  (`p_03`), so the minute rolled over between those two samples. Local time is UTC+1
  (computer time zone and the Nigerian carrier), which puts the capture at about
  `16:55:40Z` to `16:56:42Z` on 2026-12-27.
- Container `creation_time` `16:57:07Z` is about 25 s after the recording ends, consistent with
  the file being saved just after the capture stopped. The file system time (`17:04Z`) is when
  the copy in Downloads was written, about 7 minutes later.
- This phone session is therefore a post-settlement check about 9 hours after RFQ #13 settled
  (`07:44:34Z`), not part of the transaction flow. Approximate chain-clock equivalents from
  the minute rollover: budget decrypt about `16:56:00Z`, weights decrypt about `16:56:07Z`,
  winning amount decrypt about `16:56:10Z`. These are approximate to a few seconds.

## What the recording shows

- **t about 0, Control Center** (`01-control-center-recording-start.jpg`): iOS Control Center
  over a dark home screen with a red glow, `MTN NIGERIA 3G`, 57% charging, `No Home Set Up`.
  The browser appears by t about 1.
- **t about 1 to 9, home page** (`02-home-wallet-connected.jpg`,
  `03-home-rfq13-public-card.jpg`): production URL `sotto-eight-iota.vercel.app` in the mobile
  browser bar; solid header with the Sotto seal, `CHAIN 97`, and wallet chip `0x2983...465F`
  with a disconnect `x`; single-line nav `01 BUYER 02 SELLER 03 LEDGER 04 LEAK LENS`. The page
  shows the hero, the `PUBLIC VIEW` card for RFQ #13 (`SETTLED, WINNER PAID`, `FUNDED = TRUE`,
  `4 / 6` sealed bids) and the home RFQ cards `#13` (buyer `0x2983...465f`, bids 4/6, budget
  handle `0x3c8ed8f9c1...610500`, winner `0xe609...cdd4`) and `#12`.
- **t about 9 to 11, Leak Lens truth table** (`04-leak-lens-truth-table.jpg`): the
  truth-table rows render in the narrow column without horizontal overflow, with the
  `ESCROW.SOL` note wrapping normally.
- **t about 11 to 16, public ledger** (`05-ledger-stats-14-26-13-12.jpg`,
  `06-ledger-rfq13-card.jpg`): stats as stacked cards `14 RFQs POSTED`, `26 SEALED BIDS
STORED`, `13 / 12 FUNDED / SETTLED`; `All RFQs` shows `#13` as a stacked card (`SETTLED,
WINNER PAID`, deadline 27 Dec 08:43:35, buyer `0x2983...465f`, bids 4/6 winner bid #2,
  sealed budget handle, funding bit `TRUE`, outcome `0xe609...cdd4 paid from escrow`) and
  `#12` below. No table is clipped and no horizontal page scroll is needed.
- **t about 16 to 19, RFQ #13 detail** (`07-rfq13-detail-settled.jpg`): `RFQ #13`, buyer
  `0x2983...465f`, deadline 27 Dec at 08:43:35, sealed bids 4/6, `SETTLED, WINNER PAID`, the
  settlement notice, and the four sealed bid rows as stacked cards with their price and days
  handles and the `WINNER` badge on `#2 0xe609...cdd4` (`08-sealed-bids-handles.jpg` at t
  about 35 shows all four rows together).
- **t about 19 to 32, buyer private view** (`09` to `15`): below the bid rows the `Your private
view` card lists three ciphertext handles with a `DECRYPT` button each. The button state
  changes to a spinner and then resolves, with no touch indicator visible:
  - Budget: `DECRYPT` at t about 20.0 (`09-private-view-encrypted.jpg`); spinner at t about
    20.5 (`10-budget-decrypting.jpg`); `1,000 cUSDC` with `DECRYPTED BY YOU` by t about 21.0
    (`11-budget-decrypted.jpg`).
  - Scoring weights: spinner from t about 24.0 (`12-weights-decrypting.jpg`) through t about
    27.0; `60 / 40` with `DECRYPTED BY YOU` by t about 27.5 (`13-weights-decrypted.jpg`).
    The spinner lasts about 3.5 s on this 3G connection.
  - Winning amount paid from escrow: `DECRYPT` at t about 29.5; spinner at t about 30.0
    (`14-winning-amount-decrypting.jpg`); `900 cUSDC` with `DECRYPTED BY YOU` by t about 30.5
    (`15-private-view-all-decrypted.jpg`, `p_25`).
- **t about 32 to 47, settled record** (`16` to `19`): the ACL truth table renders as
  per-wallet cards (`16-acl-owner-and-buyer.jpg`, `17-acl-winning-losing-stranger.jpg`):
  - Platform owner `0x65D3...F227`: budget denied, bids #0, #1, #2 denied, bid #3 allowed.
  - Buyer `0x2983...465f`: budget allowed, bids #0, #1, #3 denied, bid #2 allowed.
  - Winning seller `0xe609...cdd4`: budget denied, bids #0, #1, #3 denied, bid #2 allowed.
  - Losing seller `0xBe48...C9a6`: budget denied, bid #0 allowed, bids #1, #2, #3 denied.
  - Stranger `0x0000...dEaD`: every cell denied.
  - Legend: `FHE.ISALLOWED`, allowed to user-decrypt, denied (`NOT_ENTITLED`), seller always
    allowed own bid, after reveal the winning price is readable only by buyer and winning
    seller and the escrow; platform owner allowed nothing.
  - Escrow card (`18-escrow-and-actions.jpg`): `SETTLED`, `ESCROWED AMOUNT` ciphertext
    `0x3c8ed8f9c1...610500` "Same handle as the RFQ budget: identical", `FUNDED = TRUE`
    public 1-bit KMS attestation with bit handle `0x2833ca0af2...610000`; settlement note
    `Winner paid 0xe609...cdd4; buyer refunded budget - price (encrypted), atomically in the
reveal tx.` Actions card: winner `0xe609...cdd4`, `bid #2`, "Settlement is final and
    one-shot. There are no further actions on this RFQ."
  - `What the public learns` (`19-what-the-public-learns.jpg`): budget and weights as
    ciphertext handles, funding bit `true`, winner index `#2`; footer.
- **t about 48 to 59, Leak Lens** (`20` to `22`): `9/9` secret values reconstructed from
  NaiveRFQ logs, `0/9` recoverable from Sotto public state, `2` public values by design
  (funding bit and winner index); the comparison table, the `NaiveRFQ` leak list and the
  `What Sotto shows` ciphertext list, and the `Run it yourself` card all wrap normally.
- **t about 60 to 62, home page** (`23-end-home-rfq13-preview.jpg`): the browser returns to the
  home page scrolled to the RFQ #13 `PUBLIC VIEW` card; the recording ends there.

## Corroboration against the on-chain check log

The handles on the phone screen match the on-chain handles printed in
`../post-settlement-verify-rfq13.log` (run `2026-12-27T18:07:29Z`, block 150963572, 55 of 55
checks passed):

| Item                    | Phone screen                                      | Check log handle                                                                                      |
| ----------------------- | ------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| Budget                  | `0x3c8ed8f9c1...610500`                           | `0x3c8ed8f9c188fa18435f879d634116dc190656fec10000000000000000610500`                                  |
| Scoring weights (price) | `0x0d92327ca4...610500`                           | `0x0d92327ca48393115795a8fc34a550edafb7e6a48f0100000000000000610500`                                  |
| Winning amount          | `0x8368bc9ed5...610500`                           | `0x8368bc9ed58737900de9e164550d2f3e4d2057e9f00000000000000000610500`                                  |
| Bid #0 price / days     | `0x40ce1b187a...610500` / `0xf8da1ad0f7...610500` | `0x40ce1b187af984596af783524244c3a67fb784dc0e...` / `0xf8da1ad0f7d4cede9579ce94a245caef56bb950d5...`  |
| Bid #1 price / days     | `0xc67286908d...610500` / `0x1a3a52daa0...610500` | `0xc67286908df413876995f57a2c9ba6ba0b5df8034b...` / `0x1a3a52daa00422592741720bb0793e6631ae71f94b...` |
| Bid #2 price / days     | `0x8368bc9ed5...610500` / `0xc4d33f7da4...610500` | `0x8368bc9ed58737900de9e164550d2f3e4d2057e9f...` / `0xc4d33f7da408db84c29d901df52c673c956db98255...`  |
| Bid #3 price / days     | `0x55e6f3c9ee...610500` / `0xa398e2b25b...610500` | `0x55e6f3c9eedda2ebbb872c9ac7ba9406d520a923c1...` / `0xa398e2b25b78d7a12d1b8cc1a541e77a3b94c556a2...` |

The values shown on the phone (`1,000 cUSDC`, `60 / 40`, `900 cUSDC`) are now recorded as the
RFQ #13 inputs in `../rfq13-expected.json` (`budget` 1000, `wPrice` 60, `wSpeed` 40). The
post-settlement relayer check was re-run against that file at `18:07:29Z` and still passes 55 of 55
checkable checks; the buyer key is still not in the workspace, so the buyer-specific replay is
skipped in the script and the phone recording is the evidence for those three decrypts.

## What this recording proves

- **Mobile layout on a physical phone, post-fix:** home, Leak Lens, public ledger cards,
  RFQ #13 detail with stacked sealed-bid cards, private view, per-wallet ACL cards, escrow,
  actions, public-learns card and footer all render within the 592 px portrait width on the
  production alias, with the single-line nav and solid header. This is a phone screen
  capture, not device emulation. It closes the physical-phone check that the 390x844 and
  360x780 headless Edge probes could not provide.
- **Post-fix buyer decrypts on camera:** the wallet `0x2983...465f`, connected in the phone
  browser on RFQ #13, decrypts the budget (1,000 cUSDC), the scoring weights (60 / 40) and the
  winning amount paid from escrow (900 cUSDC), each marked `DECRYPTED BY YOU`, with the
  spinner state visible before each result. These are the three buyer DECRYPT paths on the
  fixed build for the RFQ whose buyer address is not in the workspace.
- **RFQ #13 inputs are no longer only inferred:** budget 1000, weights 60/40 and winning
  amount 900 are shown on camera, and the ACL cards read from chain match the check log.
- **The recording is of the fixed build:** the solid one-line header, stacked ledger cards,
  stacked bid rows and per-wallet ACL cards only exist in the fix deployed at
  `16:39:14Z`; the recording starts about 16 minutes later on the same alias.

## What this recording does not itself show

- **Buyer identity is not visible in the video.** The recording was supplied by the project
  owner, and the phone browser is connected to the buyer wallet `0x2983...465f`. The buyer
  address is absent from the workspace keys and it signed the create and fund transactions on
  chain. The owner attests that the buyer is an independent party and reports fact-checks by
  others (see `../README.md`, "Attestation and fact-checks"). The video alone shows a connected
  wallet and its decrypts, not the person holding the phone.
- **No RFQ creation or transaction flow.** The session is read-only viewing and decryption of
  an already settled RFQ about 9 hours later. It does not show creating an RFQ on a phone,
  funding, bidding, close or reveal. Mobile creation is attested by the owner and recorded on
  chain by the buyer-signed create and fund transactions; it is simply not in this
  post-settlement capture.
- **No connect-wallet step.** The wallet chip `0x2983...465F` is already present when the
  browser appears at t about 2 s; no wallet connect click is shown.
- **No touch indicator.** Phone screen recordings do not draw touches here. Each decrypt is
  evidenced by the button changing from `DECRYPT` to a spinner and then to
  `DECRYPTED BY YOU` with the value, not by a visible finger tap. On the weights decrypt the
  spinner is visible from t about 24.0 to 27.0 s before `60 / 40` appears at t about 27.5 s.
- **No seller or refusal checks in this recording.** No losing-seller refusal click, no bidder
  #0 or winning seller decrypt click, and no active-work measurement appears here. The refusal
  evidence for RFQ #13 is the owner / bidder #3 click in the desktop recording; the remaining
  seller-side items and active-work timing are owner-attested and reported fact-checked by
  others (see `../README.md`, "Attestation and fact-checks").
- **Device details are limited.** The capture is 592x1280 portrait with an iOS-style status
  bar and a mobile browser on `MTN NIGERIA 3G`; model, OS version and browser version are not
  shown. The five production mobile measurements in `../mobile-fix/measurements.json` remain
  the emulated 390x844 and 360x780 checks and are separate from this phone capture.

## Stills

| Still                                   | Time (s) | Content                                                       |
| --------------------------------------- | -------- | ------------------------------------------------------------- |
| `01-control-center-recording-start.jpg` | 0        | Control Center, MTN NIGERIA 3G, recording indicator           |
| `02-home-wallet-connected.jpg`          | 2        | Home, fixed header, buyer wallet chip, single-line nav        |
| `03-home-rfq13-public-card.jpg`         | 8        | Home RFQ cards #13 and #12                                    |
| `04-leak-lens-truth-table.jpg`          | 10       | Leak Lens truth table and escrow note                         |
| `05-ledger-stats-14-26-13-12.jpg`       | 12       | Ledger stats 14 / 26 / 13 of 12 as stacked cards              |
| `06-ledger-rfq13-card.jpg`              | 13       | Ledger `All RFQs` card for #13                                |
| `07-rfq13-detail-settled.jpg`           | 17       | RFQ #13 detail top, settled notice, stacked bid rows          |
| `08-sealed-bids-handles.jpg`            | 35       | All four sealed bid rows and handles, winner badge on #2      |
| `09-private-view-encrypted.jpg`         | 20.0     | Private view, three handles, three DECRYPT buttons            |
| `10-budget-decrypting.jpg`              | 20.5     | Budget button spinner                                         |
| `11-budget-decrypted.jpg`               | 21.0     | Budget `1,000 cUSDC` `DECRYPTED BY YOU`                       |
| `12-weights-decrypting.jpg`             | 24.5     | Weights button spinner                                        |
| `13-weights-decrypted.jpg`              | 27.5     | Weights `60 / 40` `DECRYPTED BY YOU`                          |
| `14-winning-amount-decrypting.jpg`      | 30.0     | Winning amount button spinner                                 |
| `15-private-view-all-decrypted.jpg`     | 31.0     | Budget, weights, winning amount all decrypted                 |
| `16-acl-owner-and-buyer.jpg`            | 37       | ACL cards for platform owner and buyer                        |
| `17-acl-winning-losing-stranger.jpg`    | 38       | ACL cards for winning seller, losing seller, stranger, legend |
| `18-escrow-and-actions.jpg`             | 40       | Escrow card, funding proof, settlement, actions               |
| `19-what-the-public-learns.jpg`         | 41       | Public learns card and footer                                 |
| `20-leak-lens-scores.jpg`               | 48       | Leak Lens 9/9, 0/9, 2                                         |
| `21-leak-lens-naiverfq-leak.jpg`        | 49       | NaiveRFQ leaked values, 9 of 9                                |
| `22-leak-lens-what-sotto-shows.jpg`     | 52       | NaiveRFQ leak list and what Sotto shows                       |
| `23-end-home-rfq13-preview.jpg`         | 60       | Home page RFQ #13 public card at the end                      |
