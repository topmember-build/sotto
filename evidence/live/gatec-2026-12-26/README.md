# GATE C wallet run, 2026-12-26 (RFQ #11)

Second live wallet run on the deployed app (https://sotto-eight-iota.vercel.app), recorded by
the project owner while operating MetaMask. This time the 5-minute window, the 60 s confirmation
buffer and the 0.1 gwei gas proposal were live, and all three seller bids landed before the
deadline. The RFQ was closed, revealed and settled in the app.

Source recording: `C:\Users\user\Videos\Screen Recordings\Screen Recording 2026-12-26 120756.mp4`
(8:07, 487 s, 1434x952, 30 fps, H.264 + AAC, 360,440,582 bytes). MP4 creation timestamp
`2026-12-26T10:58:36Z`. The recorder timeline runs slightly faster than wall clock (frames drop
during the encryption waits), so the chain timestamps below are the clock and video times are
approximate.

## What happened

Buyer `0x65D3...F227` (the owner wallet, which is also the SottoRFQ deployer; buyer and platform
owner are the same address), budget 1,000 cUSDCMock, weights 60/40, window
**5 minutes (GATE C / walkthrough)**. Three seller wallets bid; all three sealed bids landed.

| Step                                                                | Time (UTC) | Tx                                                                   | Gas (at 0.1 gwei) |
| ------------------------------------------------------------------- | ---------- | -------------------------------------------------------------------- | ----------------: |
| `createRfq` + escrow deposit (1,000 cUSDCMock)                      | 11:00:02   | `0xe032bd01dfbde43b270ca27dc966dd37790e4387bd418713329a83de988b7bc6` |         1,263,900 |
| `attestFunding` (funding bit public-decrypts to `true`)             | 11:00:30   | `0x8266b2a4c6fff15b2c3f0364d57b4b419b0bf9c3ceebddae3ef4a687a34d5504` |           398,497 |
| Bid #0, `0xBe48...C9a6` (price 950, days 20)                        | 11:01:39   | `0x17d2ed3fe3e30017ce1df597f9f180ca973dea60dd3fd4be8f20b588887ba150` |           705,149 |
| Bid #1, `0xb36C...b477` (price 980, days 5)                         | 11:02:44   | `0x2773cddea91f0eacb2cbd35490e6aa3b8aef956eb752eb177ba8915abed0eba9` |           690,583 |
| Bid #2, `0xE609...CDD4` (price 900, days 30)                        | 11:03:48   | `0x3c9f46662740be2857e753f5dea9ef64131bb8b3481f5cc77eb7afcaa47515e1` |           693,105 |
| Deadline                                                            | 11:05:34   |                                                                      |                   |
| `close()` (SCORING UNDER FHE)                                       | 11:06:14   | `0x19814b50a83e4be99e85a3734d4919d446ceeaf99b8d789f2b4fc5cae55dba04` |         1,046,558 |
| `finalizeReveal()` (VERIFYING KMS PROOF, then SETTLED, WINNER PAID) | 11:06:49   | `0xf29489bd95fe55c98685ad95978895ca5029bd744a2816360c65a793d698bb67` |         1,242,123 |

- `RfqCreated` deadline `1798283134` (11:05:34 UTC), 5 min 32 s after the create transaction was
  mined. The deadline was computed as block time + 5 min + 60 s from a block read before the
  wallet confirmation; `createRfq` was mined 28 s later at 11:00:02, so only 32 s of the 60 s
  buffer was left after mining and the full 5 minutes were available to sellers (RFQ #10 on
  Dec 25 lost 29 s and left only 2:31, which is why its third bid missed by 3 s).
- Bid #2 landed at 11:03:48, 1 min 46 s before the deadline. All three sellers bid inside the
  window; no bid reverted in this run.
- `close()` ran 40 s after the deadline and `finalizeReveal()` 35 s after `close()`. The public
  decryption of `winnerIdxHandle` (`0x070172ae...610200`) returned 2; `RfqRevealed` emitted
  winner `0xe6090Da47f0fAbEBE79aF956dEc0De633a45cdd4` (bid #2) and the escrow emitted
  `WinnerPaid(rfqId 11, winner 0xE609...CDD4)` in the same transaction. Deposit state is
  `Settled` (4).
- Gas paid at 0.1 gwei: buyer `0.0003951078` tBNB in total for create, attest, close and reveal
  (3,951,078 gas); bid #0 `0.0000705149` tBNB, bid #1 `0.0000690583` tBNB, bid #2
  `0.0000693105` tBNB. At MetaMask's 1 gwei default the buyer would have paid about 0.00395 tBNB.
- The winning bid was entered on screen as 900 cUSDCMock and 30 days. The buyer key decrypts
  `winnerPriceHandle` (`0x26512590...610500`, the same handle as bid #2's price handle) to
  900,000,000 raw units (900 cUSDCMock). The buyer key is denied (`NOT_ENTITLED`) on the winning
  bid's days handle and on both handles of both losing bids; every non-party key tested is
  denied on the budget, the winning price and all three bid price handles.

## What the recording shows (video time approximate)

- 0:00 to 0:24: buyer console, wallet `0x65D3...F227`, budget 1000, weights 60/40, window
  "5 minutes (GATE C / walkthrough)", pending states `CHECKING YOUR CONFIDENTIAL BALANCE...`
  and `PROVING FUNDS WITH THE KMS...`.
- 0:32 to 1:30: seller `0xBe48...C9a6` enters 950 / 20 days, `ENCRYPTING & SEALING...`, then
  `Bid sealed and submitted`.
- 1:36 to 3:00: seller `0xb36C...b477` enters 980 / 5 days and seals bid #1.
- 2:56 to 3:58: seller `0xE609...CDD4` enters 900 / 30 days and seals bid #2; the ledger then
  shows `Sealed bids (3/6)`.
- 5:52 to 6:34: buyer view of RFQ #11, `OPEN FOR SEALED BIDS`, 3 bids, escrow `FUNDED`,
  private-view DECRYPT buttons; after the deadline the action shows `CLOSE & REVEAL BIDS`.
- 6:26: `SCORING UNDER FHE...` (close in flight). 6:44: `VERIFYING KMS PROOF...` (reveal in
  flight). 7:04: `Settled. Winner 0xE609...cdd4 (bid #2) was paid from escrow, and the buyer's
encrypted change was refunded in the same transaction. Every losing bid stays sealed forever.`
  Escrow badge `SETTLED`, bid #2 tagged `WINNER`.
- 7:08 to 7:38: settled record and the buyer's `Your private view` (budget, weights and
  `WINNING AMOUNT PAID FROM ESCROW` with DECRYPT buttons); Leak Lens is opened briefly.
- 7:40 to 8:06: `All RFQs` list (12 posted, 19 sealed bids, 11 funded / 10 settled; #11
  `SETTLED, WINNER PAID`, winner `0xe609...cdd4`), then back to RFQ #11.

## Stills

- `01-buyer-form-5min-window.jpg`: buyer form, 1000 / 60 / 40, window "5 minutes (GATE C /
  walkthrough)", `CHECKING YOUR CONFIDENTIAL BALANCE...`.
- `02-third-bid-sealed.jpg`: third seller `0xE609...CDD4` with `Bid sealed and submitted` for
  bid #2 (`price 0x26512590...610500`, `days 0xd7d5118e...610500`), live ACL table.
- `03-closing-bids-scoring-fhe.jpg`: three sealed bids with `SCORING UNDER FHE...` in Actions.
- `04-verifying-kms-proof.jpg`: buyer private view (`budget`, `weights` with DECRYPT) and
  `VERIFYING KMS PROOF...` while the reveal transaction is in flight; the buyer is not yet
  allowed bid #2 in the visible ACL table.
- `05-settled-winner-paid.jpg`: RFQ #11 `SETTLED, WINNER PAID`, winner `0xe609...cdd4` bid #2,
  escrow `SETTLED`, settlement note.
- `06-all-rfqs-settled.jpg`: All RFQs table with #11 settled and winner paid.

## What the recording does not show

- No DECRYPT button was clicked in the recording, so it contains no decrypted number and no
  `NOT_ENTITLED` refusal toast from a losing seller. Steps 7 and 8 of
  `sotto-demo-video/WALLET-WALKTHROUGH.md` are not in this take.
- The operator is the project owner, not a stranger, and the four wallets were switched by the
  same person. Active work was not instrumented; wall clock from `createRfq` to settlement was
  6 min 47 s, of which 1 min 46 s was the wait after the last bid until the deadline.
- The three bidder keys are not in the workspace: `.sotto-wallets.json` holds a different buyer
  and six non-bidding sellers. The winner's own-bid and own-days decryptions therefore could
  not be replayed from a script.
- Two follow-up clips recorded by the owner the same day show the DECRYPT clicks and the
  losing-seller `NOT_ENTITLED` refusal, and expose a wallet-switch state bug (see the next
  section).

## Follow-up decrypt clips (2026-12-26, before the state fix)

Two more owner recordings on the same settled RFQ #11, made later the same morning. They show
the DECRYPT buttons and losing-seller refusal that the main recording did not, and they
exposed a wallet-switch display bug that was fixed and deployed the same day. Both clips
predate that fix.

### Clip 1: buyer decrypts budget, weights and winning amount

- Source: `C:\Users\user\Videos\Screen Recordings\Screen Recording 2026-12-26 123148.mp4`
  (67.3 s, 2,019 frames, 1418x958, 30 fps, H.264 + AAC stereo, 49,184,774 bytes, SHA-256
  `ba0b2640957576c9fbe96426385ee6f98c8a39f302d1156fe6bd47bb2d172595`); MP4 creation
  timestamp `2026-12-26T11:30:41Z`.
- Wallet: buyer `0x65D3...F227` on RFQ #11 (`SETTLED, WINNER PAID`). At the start the three
  `Your private view` rows show ciphertext handles.
- ~0:17 budget DECRYPT clicked (spinner at 0:18 to 0:20); `1,000 cUSDC / DECRYPTED BY YOU`
  shown by ~0:26.
- ~0:27 scoring-weights DECRYPT clicked (spinner at 0:28 to 0:34); `60 / 40 / DECRYPTED BY
YOU` shown by ~0:40 while the winning amount is still encrypted.
- ~0:47 winning-amount DECRYPT clicked (spinner at 0:48 to 0:56); `900 cUSDC / DECRYPTED BY
YOU` shown by ~1:00. The ACL truth table below shows the platform owner/buyer allowed on
  the budget and bid #2, denied on bids #0 and #1, and the winning seller allowed on bid #2
  only.
- What it shows: the buyer wallet's own DECRYPT clicks succeed through the app and return
  1,000 cUSDC, 60 / 40 and 900 cUSDC. What it does not show: the losing-seller refusal or any
  bidder own-bid decrypt.

### Clip 2: losing seller decrypts own bid and is refused the winning amount

- Source: `C:\Users\user\Videos\Screen Recordings\Screen Recording 2026-12-26 123454.mp4`
  (121.1 s, 3,632 frames, 1424x956, 30 fps, H.264 + AAC stereo, 88,725,309 bytes, SHA-256
  `8e2ff21ca6796f963d740217b6582e6e079529be74345449f5b31b703a88200c`); MP4 creation
  timestamp `2026-12-26T11:32:53Z`.
- 0:00 to ~0:50: losing seller #0 `0xBe48...C9a6` (bid #0, 950 cUSDC / 20 days).
  - Bid price DECRYPT clicked ~0:13; `950 cUSDC / DECRYPTED BY YOU` shown by ~0:24.
  - Bid delivery-time DECRYPT clicked ~0:35; `20 days / DECRYPTED BY YOU` shown by ~0:42.
  - `Try to decrypt it anyway` clicked ~0:43 (spinner at 0:43 to 0:49); at ~0:50 the app
    shows `The on-chain ACL does not allow this wallet to decrypt that value (NOT_ENTITLED).`
    while the seller's own bid stays decrypted.
- ~0:55 to 2:01: the operator switches wallets (seller #1 `0xb36C...B477`, winner
  `0xE609...CDD4`, buyer, back to seller #0, and so on). No new decrypt value is produced
  for these wallets. Instead the previous wallet's plaintext and `NOT_ENTITLED` banner stay
  on screen under the new wallet:
  - Seller #1 `0xb36C...B477` sees `YOUR BID: PRICE 950 cUSDC` and `20 days` plus the
    `NOT_ENTITLED` banner inherited from seller #0. Bid #1 is actually 980 cUSDC / 5 days.
  - Winner `0xE609...CDD4` sees `YOUR BID: PRICE 950 cUSDC`, `20 days`,
    `YOU WON: AMOUNT PAID TO YOU 900 cUSDC` (the last inherited from the buyer's earlier
    session) and the `NOT_ENTITLED` banner. Bid #2 is actually 900 cUSDC / 30 days.
  - Buyer `0x65D3...F227` sees the 1,000 / 60 / 40 / 900 values from clip 1 with the
    `NOT_ENTITLED` banner still showing.
  - Near 1:36 seller #1 clicks `Try a losing bid`; the banner clears briefly, the spinner
    runs, and the banner returns with no new value.
- Root cause (app code, not the contracts or relayer): `RfqDetail.tsx` kept the private-view
  `revealed` values, `viewError` and `viewBusy` in component state that was not tied to the
  connected account. Switching MetaMask accounts kept the page mounted, so the next wallet
  rendered the previous wallet's plaintext and error. `tryDecryptLosing` also picked the
  first losing bid regardless of who owned it: for seller #0 that is their own bid, and for
  seller #1 it picked bid #0 (still denied, so no leak). No ciphertext was decrypted for a
  wrong wallet and no ACL was bypassed; the screen was wrong, not the chain.
- Fix deployed 2026-12-26: `web/src/components/RfqDetail.tsx` now tags private-view state
  with the lowercase account, shows values/busy/error only for the current account, drops
  late results from a request started under a previous account, resets action and notice on
  account change, and renders `Try a losing bid` only when a losing bid owned by another
  seller exists. Production probe `prod-decrypt-fix-2026-12-26.log` shows the new chunk
  `/_next/static/immutable/chunks/1038fxnr7jv57.js` contains `No losing bid from another
seller on this RFQ.` and no chunk contains the old `No losing bid on this RFQ.` string.

### Follow-up clip stills

- `07-buyer-budget-decrypted-weights-loading.jpg`: clip 1, buyer budget decrypted to
  1,000 cUSDC while scoring weights are decrypting.
- `08-buyer-private-view-decrypted.jpg`: clip 1, buyer private view with 1,000 cUSDC,
  60 / 40 and 900 cUSDC all marked `DECRYPTED BY YOU`.
- `09-losing-seller-own-bid-decrypted.jpg`: clip 2, seller #0 `0xBe48...C9a6` with own bid
  price 950 cUSDC and delivery time 20 days `DECRYPTED BY YOU`, cursor on
  `Try to decrypt it anyway`.
- `10-losing-seller-not-entitled.jpg`: clip 2, seller #0 after the refusal click, with the
  `NOT_ENTITLED` banner under the still-decrypted own bid.
- `11-account-switch-stale-before-fix.jpg`: clip 2 (pre-fix), winner `0xE609...CDD4`
  showing seller #0's 950 cUSDC / 20 days plus the inherited `NOT_ENTITLED` banner.
- `12-account-switch-seller-b-stale-before-fix.jpg`: clip 2 (pre-fix), seller #1
  `0xb36C...B477` showing seller #0's 950 cUSDC / 20 days plus the inherited banner.

## Independent post-settlement verification (read-only, script)

`node scripts/verify-settled-rfq.mjs 11 --expect-file
evidence/live/gatec-2026-12-26/rfq11-expected.json --save` at 2026-12-26T11:45:54Z, block 150721174. It sends no transactions. Full output: `post-settlement-verify-rfq11.log` and
`post-settlement-verify-rfq11.json`; expected inputs (typed on screen in the recording) are in
`rfq11-expected.json`.

Public decryption: `winnerIdxHandle` returned **2**, matching on-chain `winnerIndex`.

On-chain ACL (`isBudgetReadable` / `isPriceReadable`), one row per unique address:

| Address                                               | Role                                          | Budget | #0    | #1   | #2    |
| ----------------------------------------------------- | --------------------------------------------- | ------ | ----- | ---- | ----- |
| `0x65D3...F227`                                       | SottoRFQ owner + buyer (same address)         | ALLOW  | deny  | deny | ALLOW |
| `0xBe48...C9a6`                                       | bidder #0                                     | deny   | ALLOW | deny | deny  |
| `0xb36C...b477`                                       | bidder #1                                     | deny   | ALLOW | deny | deny  |
| `0xE609...CDD4`                                       | bidder #2 (winner)                            | deny   | deny  | deny | ALLOW |
| `0xe31D...2b2A`                                       | `.sotto-wallets.json` buyer, not a party here | deny   | deny  | deny | deny  |
| book sellers A to F, random stranger, `0x0000...dEaD` | not parties                                   | deny   | deny  | deny | deny  |

Live relayer checks through https://relayer.testnet.zama.org (49 of 49 passed):

- Buyer key (`0x65D3...F227`, also the SottoRFQ owner key) decrypts: budget handle =
  1,000,000,000 raw units (1,000 cUSDCMock); weight price = 60; weight speed = 40;
  `winnerPriceHandle` = 900,000,000 raw units (900 cUSDCMock).
- Buyer key is denied (`NOT_ENTITLED`) on: the winning bid's days handle, and both handles of
  both losing bids (price and days of bid #0 and bid #1).
- Every other local key (the `.sotto-wallets.json` buyer, book sellers A to F, a random
  stranger) is denied (`NOT_ENTITLED`) on the budget handle, `winnerPriceHandle` and all three
  bid price handles.
- Skipped because the keys are not in the workspace: bidder #0, #1 and #2 decrypting their own
  bids. The chain rows above show each bidder allowed on their own bid only; the relayer
  enforcement itself is demonstrated by the buyer, days-handle and non-party results above, and
  by the GATE D run (`evidence/nym/e2e-rfq.json`, 7 live denials including buyer, winner,
  losing sellers and owner).
- The winning seller's price handle is the same handle as `winnerPriceHandle`
  (`0x26512590...610500`), and the winner's ACL row on bid #2 is ALLOW.

## Relayer hardening deployed the same day

The owner reported `Fetch https://relayer.testnet.zama.org/v2/keyurl failed!` twice on the
deployed app on 2026-12-26. The web app now treats dropped relayer fetches, 429 or 5xx
responses from the relayer origin and unparseable edge responses as transient:

- `web/src/lib/format.ts`: `relayerTransientFailure` recognises those failures in the error
  cause chain and `errorMessage` shows a plain message: the testnet relayer is unavailable or
  could not be reached, the call was retried automatically and nothing was sent on-chain.
  Auth errors, other 4xx responses and on-chain ACL refusals are not retried.
- `web/src/lib/rfq.ts`: `withRelayerRetry` wraps `sdk.encrypt`, `sdk.decryption.decryptValues`
  and `sdk.decryption.decryptPublicValues` in two extra retries (1.5 s and 4 s), rethrowing
  non-transient errors immediately.

Deployed to production. `prod-relayer-msg-2026-12-26.log` confirms the live page's chunk
`/_next/static/immutable/chunks/32_loizcjyfln.js` serves the new message. No relayer error
appeared during the RFQ #11 run.

## GATE C status after this run

- **Proven live with MetaMask:** buyer create and funding attestation, three sealed bids
  landing inside a 5-minute window with the 60 s buffer, `close()`, KMS public decryption of
  the winner index, `finalizeReveal()` paying the winner and refunding encrypted change,
  settled record and ledger list, at 0.1 gwei gas.
- **Proven in the follow-up decrypt clips (pre-fix build):** buyer wallet clicks DECRYPT for
  budget, scoring weights and winning amount and gets `1,000 cUSDC`, `60 / 40` and
  `900 cUSDC` (clip 1); losing seller #0 clicks DECRYPT for their own bid and gets
  `950 cUSDC` and `20 days`, then clicks `Try to decrypt it anyway` and gets the
  `NOT_ENTITLED` banner (clip 2). Clip 2's later wallet views are stale state from the
  wallet-switch bug and are not fresh decrypt evidence for seller #1, the winner or the
  buyer.
- **Verified read-only against RFQ #11:** post-settlement ACL truth table, public decryption of
  the winner index, buyer decryption of budget, weights and winning price, and `NOT_ENTITLED`
  denials for the buyer on the winning days handle and all four losing-bid handles, and for
  every non-party key on the budget, winning price and all three bid price handles.
- **Still open for full GATE C:** a clean post-fix take (without stale wallet-switch values)
  showing the losing-seller refusal and a buyer or winner DECRYPT click; a stranger as
  operator; and measured active work under 90 seconds excluding the programmed deadline wait.
  The old Dec 25 folder `evidence/live/gatec-2026-12-25/` remains for RFQ #10.
