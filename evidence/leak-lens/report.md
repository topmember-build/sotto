# Leak Lens: the same auction, two chains of evidence

Generated 2026-12-23T07:16:24.846Z on BSC testnet (chain 97) by `npm run leak-lens`.

The same three-bid auction (budget 45,000; weights 60/40; bids A 42,000/20d, B 44,000/5d, C 40,000/30d)
ran on two contracts:

- **NaiveRFQ** `0x7c04c529d9b1dc1c338320ae05afac0b0bb7ef4e` ([deploy](https://testnet.bscscan.com/tx/0xe0b8cc0ee31d6e8b411a8306d736347f633dfb72378a00c29290231aeb08bde6), [create](https://testnet.bscscan.com/tx/0x5e386e42e5c6ce38fd95cbbf6262271ff13bcd2f12d8efb6d8ecbf728e29ed69), [close](https://testnet.bscscan.com/tx/0xe1b62a7cdd1db38fb09412fb738c12c8cda0bfe84a60ffa5af47e75d395c24a3)): a deliberately public baseline.
- **SottoRFQ** `0x088a1c5d93a06fe43a28dfbf3b845d34e4a842d3` ([contract](https://testnet.bscscan.com/address/0x088a1c5d93a06fe43a28dfbf3b845d34e4a842d3)): the hardened deployment, RFQ #0.

| Secret value                | NaiveRFQ from public logs | Sotto from public state |
| --------------------------- | ------------------------- | ----------------------- |
| Buyer budget                | 45000                     | not recoverable         |
| Weight for price            | 60                        | not recoverable         |
| Weight for speed            | 40                        | not recoverable         |
| Bid A price / days          | 42000 / 20                | not recoverable         |
| Bid B price / days          | 44000 / 5                 | not recoverable         |
| Bid C price / days          | 40000 / 30                | not recoverable         |
| **Secret values recovered** | **9 of 9**                | **0 of 9**              |

## What NaiveRFQ leaks

From `RfqCreated`, `BidSubmitted` and `RfqRevealed` logs alone, anyone can reconstruct:

- budget **45000** and weights **60/40**
- bid #0: 0xCBc3...06e4 offered **42000** in **20 days**
- bid #1: 0xE599...F12f offered **44000** in **5 days**
- bid #2: 0x92EE...4108 offered **40000** in **30 days**
- winner **#2** at **40000**

## What Sotto shows

Public by design: buyer `0xe31D258140673614EC0195b1F2d20EB12EDE2b2A`, 3 seller addresses, the funding bit (funded),
the winner index (#2) and the winner address `0x92EE01D6ED54E8cf532B8BEEC36319e884444108`.

Opaque handles, not values:

- budget `0xcd7fc0513d5943b18e2b5a6d37d3b8f294a792a1d70000000000000000610500`
- weights `0xa210...0500` / `0x790b...0500`
- bid #0 `0xee38...0500` / `0xf556...0500`
- bid #1 `0x0b70...0500` / `0xfaf7...0500`
- bid #2 `0xa8e4...0500` / `0x8968...0500`

Full data: [comparison.json](comparison.json).
