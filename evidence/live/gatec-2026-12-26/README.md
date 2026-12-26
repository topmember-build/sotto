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

| Step | Time (UTC) | Tx | Gas (at 0.1 gwei) |
|---|---|---|---:|
| `createRfq` + escrow deposit (1,000 cUSDCMock) | 11:00:02 | `0xe032bd01dfbde43b270ca27dc966dd37790e4387bd418713329a83de988b7bc6` | 1,263,900 |
| `attestFunding` (funding bit public-decrypts to `true`) | 11:00:30 | `0x8266b2a4c6fff15b2c3f0364d57b4b419b0bf9c3ceebddae3ef4a687a34d5504` | 398,497 |
| Bid #0, `0xBe48...C9a6` (price 950, days 20) | 11:01:39 | `0x17d2ed3fe3e30017ce1df597f9f180ca973dea60dd3fd4be8f20b588887ba150` | 705,149 |
| Bid #1, `0xb36C...b477` (price 980, days 5) | 11:02:44 | `0x2773cddea91f0eacb2cbd35490e6aa3b8aef956eb752eb177ba8915abed0eba9` | 690,583 |
| Bid #2, `0xE609...CDD4` (price 900, days 30) | 11:03:48 | `0x3c9f46662740be2857e753f5dea9ef64131bb8b3481f5cc77eb7afcaa47515e1` | 693,105 |
| Deadline | 11:05:34 | | |
| `close()` (SCORING UNDER FHE) | 11:06:14 | `0x19814b50a83e4be99e85a3734d4919d446ceeaf99b8d789f2b4fc5cae55dba04` | 1,046,558 |
| `finalizeReveal()` (VERIFYING KMS PROOF, then SETTLED, WINNER PAID) | 11:06:49 | `0xf29489bd95fe55c98685ad95978895ca5029bd744a2816360c65a793d698bb67` | 1,242,123 |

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

## Independent post-settlement verification (read-only, script)

`node scripts/verify-settled-rfq.mjs 11 --expect-file
evidence/live/gatec-2026-12-26/rfq11-expected.json --save` at 2026-12-26T11:45:54Z, block
150721174. It sends no transactions. Full output: `post-settlement-verify-rfq11.log` and
`post-settlement-verify-rfq11.json`; expected inputs (typed on screen in the recording) are in
`rfq11-expected.json`.

Public decryption: `winnerIdxHandle` returned **2**, matching on-chain `winnerIndex`.

On-chain ACL (`isBudgetReadable` / `isPriceReadable`), one row per unique address:

| Address | Role | Budget | #0 | #1 | #2 |
|---|---|---|---|---|---|
| `0x65D3...F227` | SottoRFQ owner + buyer (same address) | ALLOW | deny | deny | ALLOW |
| `0xBe48...C9a6` | bidder #0 | deny | ALLOW | deny | deny |
| `0xb36C...b477` | bidder #1 | deny | ALLOW | deny | deny |
| `0xE609...CDD4` | bidder #2 (winner) | deny | deny | deny | ALLOW |
| `0xe31D...2b2A` | `.sotto-wallets.json` buyer, not a party here | deny | deny | deny | deny |
| book sellers A to F, random stranger, `0x0000...dEaD` | not parties | deny | deny | deny | deny |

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
- **Verified read-only against RFQ #11:** post-settlement ACL truth table, public decryption of
  the winner index, buyer decryption of budget, weights and winning price, and `NOT_ENTITLED`
  denials for the buyer on the winning days handle and all four losing-bid handles, and for
  every non-party key on the budget, winning price and all three bid price handles.
- **Still open in the recording:** the losing-seller `NOT_ENTITLED` refusal and the winner or
  buyer DECRYPT click, and a stranger-run under-90-second active-work measurement. The old
  Dec 25 folder `evidence/live/gatec-2026-12-25/` remains for RFQ #10.
