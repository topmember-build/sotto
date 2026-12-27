# Sotto privacy design: what stays encrypted and who can decrypt what

Sotto's privacy claim is narrow enough to check on chain. This page states the claim, lists every
decryption right the system grants, and says what Sotto does not hide. The adversarial view is in
[THREAT_MODEL.md](THREAT_MODEL.md); the network-metadata layer is in [ROUTING.md](ROUTING.md).

## 1. The claim

During and after an auction:

- The buyer's budget and scoring weights are readable only by the buyer.
- During the auction, every bid's price and delivery time are readable only by the seller who
  submitted it.
- After settlement, the winning bid's price becomes readable by the buyer and the winning seller,
  in addition to the winning seller's own access. The escrow contract holds persistent ciphertext
  access after reveal, but it has no decryption call or key. The winning price is never publicly
  decryptable.
- Losing bids never become readable by anyone except the seller who wrote them.
- Encrypted range checks (`eligible` per bid, `paramsOk` per RFQ) are computed under FHE and are
  readable only by the contract. They never become public and never block a transaction; they only
  decide eligibility inside `close()`.
- Across the whole system, only two values per RFQ are ever publicly decrypted: one bit saying
  whether the escrow funded fully, and the winner index.

The live runs verify this two ways: by reading the on-chain ACL (`isBudgetReadable`,
`isPriceReadable`) and by asking the real relayer to decrypt and receiving `NOT_ENTITLED`.

## 2. Disclosure matrix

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

"Escrow contract" means `SottoEscrow` holds ACL on the budget ciphertext and, from reveal onward, on
the winning price ciphertext, so the token contract can compute transfers. That winning-price ACL is
persistent and is not revoked after settlement; the escrow is code with no key and no decrypt call,
so the right is never exercised.

## 3. Decryption rights, right by right

Every FHEVM ciphertext has an on-chain ACL. A decryption request to the relayer succeeds only if
the requesting wallet is on that ACL (or the handle was made publicly decryptable).

| Value                                                                              | ACL granted by                         | Granted to                                                          | Mechanism                                                                                                                        |
| ---------------------------------------------------------------------------------- | -------------------------------------- | ------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Budget                                                                             | `createRfq`                            | RFQ contract, buyer, escrow                                         | User decryption by buyer. Never public.                                                                                          |
| Weights (`wPrice`, `wSpeed`)                                                       | `createRfq`                            | RFQ contract, buyer                                                 | User decryption by buyer. Never public.                                                                                          |
| Bid price and delivery days                                                        | `submitBid`                            | RFQ contract, the bidding seller                                    | User decryption by that seller.                                                                                                  |
| Winning price                                                                      | `finalizeReveal`                       | buyer, winning seller, escrow (added to existing grants)            | User decryption by buyer and winning seller after reveal. The escrow grant is persistent but unused (no decrypt path).           |
| Intermediate scores, `bestScore`, `withinBudget`, `better`, `eligible`, `paramsOk` | internal to `close()` / creation / bid | RFQ contract only (`allowThis`)                                     | Never decryptable by anyone.                                                                                                     |
| `fundingOk`                                                                        | `SottoEscrow.deposit`                  | the escrow contract (`allowThis`), and `makePubliclyDecryptable`    | KMS public decryption; the proof is checked on-chain in `attestFunding`. The RFQ carries the handle but holds no ACL on the bit. |
| `winnerIdx`                                                                        | `SottoRFQ.close`                       | RFQ contract, and `makePubliclyDecryptable`                         | KMS public decryption; the proof is checked on-chain in `finalizeReveal`.                                                        |
| `change` (budget minus winning price)                                              | `SottoEscrow.settle`                   | escrow contract (persistent `allowThis`) and transient token access | Never decryptable. Paid to the buyer as a confidential transfer.                                                                 |

Notes:

- `FHE.allowTransient` gives the token contract access only for the duration of the call that
  moves funds. It is not a persistent grant.
- A bid's proof is bound to the contract and the encrypting address, so nobody else can submit
  someone else's ciphertext.
- The owner of `SottoRFQ` appears in no ACL. That is deliberate and tested.

## 4. What is public by design, and why

- **The funding bit.** A buyer must prove they can pay without revealing how much. The escrow
  compares the amount that moved with the requested budget and publishes a single bit: fully
  funded or not. Bidding opens only on `true`. An underfunded RFQ is dead and moves no funds.
- **The winner index.** A procurement must name a winner. The contract computes the argmin under
  encryption and makes only the winning index publicly decryptable. The winner's address is then
  public as the seller of record.
- **Bid count and addresses.** Needed for the auction to be auditable and for the winner to be
  identifiable. Sotto does not hide who bid, only what they bid.
- **The winning amount is not public.** The winner and the buyer can decrypt it; the public sees
  only that the winner was paid.

## 5. Network metadata

On chain, privacy is about values. Off chain, the same wallet's RPC and relayer requests reveal
its IP address, which links a bidder address to a network identity at the exact block. The mixnet
reference client in `scripts/nym/` closes that gap for the Node client:

- Every application request to the BSC RPC, the Zama relayer, the Zama key bucket and the Sepolia
  key-verification RPC goes through the Nym mixnet.
- `globalThis.fetch` is fail-closed: a request to any non-allowlisted host throws before any I/O.
- A `node:diagnostics_channel` detector flags any direct socket opened after the tunnel is ready;
  a run with a bypass fails.

What the mixnet does not hide: the wallet addresses and the timing on chain, the exit node seeing
the request content (it is HTTPS to the destination from the exit), or correlation by an
adversary who observes both ends of the mixnet. The browser app does not use the mixnet. Details
and numbers: [ROUTING.md](ROUTING.md).

## 6. Metadata that remains

- The buyer's address, every bidder's address and their bid blocks.
- The deadline, bid count (up to 6), funding bit, winner and winner index.
- Gas used and transaction sizes.
- Wallet funding history on chain, which can link addresses if they were funded from the same
  source.
- For the hosted web app, the client IP reaches the `/api/rpc` route on Vercel.

## 7. How to verify the claim yourself

1. Read `isBudgetReadable(id, owner)` and `isPriceReadable(id, idx, who)` on
   `0x088a1c5d93a06fe43a28dfbf3b845d34e4a842d3` for any settled RFQ.
2. Open `/rfq/1` on https://sotto-eight-iota.vercel.app (no wallet needed) to see the ACL truth
   table for RFQ #1, live from chain.
3. With a wallet, press "try to decrypt it anyway" on the winning amount, or "try a losing bid",
   as a non-entitled account: the relayer answers `NOT_ENTITLED`.
4. Run the tests (`npm test`) for the same properties on fresh auctions, including underfunded and
   zero-bid cases.
5. For network metadata, run `scripts/nym/` against the same contracts and read the detector
   output in `evidence/nym/`.
