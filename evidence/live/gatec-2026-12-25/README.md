# GATE C wallet run, 2026-12-25 (RFQ #10)

First live run driven through MetaMask on the deployed app (https://sotto-eight-iota.vercel.app),
recorded by the project owner. Source video:
`C:\Users\user\Videos\Screen Recordings\Screen Recording 2026-12-25 080917.mp4` (4:55, 1432x964).

## What happened

The run used a 3-minute bidding window and the owner wallet `0x65D3...F227` as buyer (10,000
cUSDCMock shielded). Two sellers bid before the deadline; the third seller started encrypting at
about 07:07:2x and its transaction was mined after the deadline (reverted `DeadlinePassed()`).
The RFQ was then closed and revealed from the app, and settled atomically.

| Step                                                          | Time (UTC) | Tx                                                                   | Gas (paid at 1 gwei) |
| ------------------------------------------------------------- | ---------- | -------------------------------------------------------------------- | -------------------: |
| `createRfq` (budget 1,000, weights 60/40, 3 min)              | 07:05:17   | `0x06eb96d9d8780c461c13c3bfc2919724c329aa8251b6d4a54d457ff7226535ec` |            1,263,888 |
| `attestFunding` (funding bit true)                            | 07:05:38   | `0x18392e8a63ef2d6826e3cde449791657188b41e3a7f3f20f8ad08dfd9ca057d1` |              398,461 |
| Bid #0, `0xBe48...C9a6` (price 950, days 20)                  | 07:06:29   | `0x9951b7a943d458c27d3f4619e63d1c70de928e33fe47cffb2779d484ffa46c69` |              705,173 |
| Bid #1, `0xb36C...b477` (price 980, days 5)                   | 07:07:11   | `0xbe080446d5e6fc37634807144b3f0210dddf7d0c5820d90a9a80a918a1e18c9b` |              690,595 |
| Deadline                                                      | 07:07:48   |                                                                      |                      |
| Third seller `0xE609...CDD4` bid, reverted `DeadlinePassed()` | 07:07:51   | `0x21974ac400364ca992e5709ba033480172a376f21e6b42bb88795ce152a6fe5b` |      34,490 (revert) |
| `close()` (2 bids)                                            | 07:08:25   | `0x42069d7d9c1fb2a8030353c4f0d9eed3151119098e635530d8d73a4aef5e4ecf` |              778,630 |
| `finalizeReveal` (winner index 0, seller paid 950)            | 07:08:52   | `0x8a1d38a468dea4a789231197f576a57bb60d3c74195de90c2c10afd0306ab307` |            1,216,710 |

- Buyer `0x65D3...F227` paid 0.003658 tBNB in gas at 1 gwei; the two bidders paid 0.000705 and
  0.000691 tBNB.
- `RfqCreated` deadline `1798182468` (07:07:48 UTC). The create transaction was mined at 07:05:17,
  so the window from mining was 2:31, not 3:00: the app computed the deadline from a block
  timestamp fetched before browser encryption and MetaMask confirmation (29 s lost).
- The third seller's bid (`0xE609...CDD4`) was mined at 07:07:51, three seconds after the
  deadline, and reverted with `DeadlinePassed()`. The app showed only
  `Transaction reverted: 0x21974ac4...` with no decoded reason. With the 60 s buffer added since,
  the deadline would have been 07:08:48 and that 07:07:51 bid would have been counted.
- Seller balances after the run: `0xBe48...C9a6` 0.00981 tBNB, `0xb36C...b477` 0.00929 tBNB,
  `0xE609...CDD4` 0.00997 tBNB. The buyer (owner) holds 0.00476 tBNB.
- After settlement the ACL table shows: owner denied on bid #0 and bid #1; winning seller
  `0xBe48...C9a6` allowed on #0; losing seller `0xb36C...b477` allowed on #1; stranger denied
  everywhere; winner index public `#0`.

## Fixes made from this run (deployed 2026-12-25)

1. **60 s deadline buffer and fresh block read.** The buyer page now encrypts first, reads the
   latest block, and sets `deadline = block.timestamp + window + 60 s`, so wallet confirmation is
   not taken out of the window.
2. **5-minute minimum window.** The 1-minute option was removed earlier; the 3-minute option was
   removed after this run and 5 minutes is now the minimum and the GATE C / walkthrough label.
3. **0.1 gwei gas proposal.** BSC testnet accepts 0.1 gwei (verified with a 21,000 gas transfer at
   `0xb76ab153...96b1e`, effective gas price 0.1 gwei) while MetaMask defaults to 1 gwei. The app
   now proposes the node's gas price on mint, operator approve, createRfq, attestFunding,
   submitBid, close, finalizeReveal and reclaimEmpty. The same run would cost about 0.00037 tBNB
   for the buyer and 0.00007 tBNB per bid.
4. **Readable revert reasons.** A reverted transaction is replayed with `eth_call` at the previous
   block and the custom error is decoded (`DeadlinePassed`, `DeadlineNotReached`, `AlreadyBid`,
   `AuctionFull`, etc.) instead of printing only the transaction hash.

## Stills

- `01-buyer-form.png`: buyer console, budget 1,000, weights 60/40, 3-minute window (before the
  5-minute minimum).
- `02-third-seller-encrypting.png`: two sealed bids on chain; the third seller is encrypting
  900 cUSDC / 30 days.
- `03-deadline-passed.png`: two sealed bids and the raw `Transaction reverted: 0x...` message
  after the third seller's bid missed the deadline.
- `04-settled-acl.png`: settled RFQ #10, winner `0xBe48...C9a6` bid #0, ACL truth table live.

## Still missing for a full GATE C take

- Third seller bid lands (needs the 5-minute window).
- Post-settlement `NOT_ENTITLED` refusal from a losing seller and winner amount decrypt
  (steps 7 and 8 in `sotto-demo-video/WALLET-WALKTHROUGH.md`; not reached in this recording).
