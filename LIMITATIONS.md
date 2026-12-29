# Sotto: limits and what still leaks

This is the honest edge of the privacy claim. If a statement is not here or in
[ROUTING.md](ROUTING.md), it is not claimed.

## What stays hidden

- The buyer's budget and scoring weights.
- Every bid amount and delivery time, including the losing bids after settlement.
- The winning amount on-chain (only the winning seller and the buyer can decrypt it; the escrow
  contract holds persistent ciphertext access after reveal but has no decrypt call or key).

## What is public

- **Addresses and timing.** The buyer's address, every bidder's address, the block each bid lands
  in, the deadline, the number of bids (up to 6), and the winner's address. The mixnet layer
  removes the IP-to-address link for the reference client; it does not hide the addresses or the
  timing from the chain itself.
- **Bid count.** How many sellers bid is visible and can hint at demand.
- **The funding bit.** Whether the buyer's escrow funded fully is public by design. That is the
  price of proof of funds without revealing the amount.
- **The winner index.** The winner is public by design. Within `SottoRFQ`, only the encrypted
  winner index is made publicly decryptable; system-wide the other public value is the escrow's
  funding bit.
- **Ciphertext handles.** Budget, weights and bid ciphertexts are stored on-chain as handles.
  Handles are opaque without KMS decryption rights.
- **Transaction calldata and gas.** Transaction sizes and gas costs are visible.

## Trust assumptions

- **KMS and relayer (Zama FHEVM).** Correct execution relies on the Zama KMS threshold network
  for public decryptions and user decryptions, and on the FHEVM coprocessor for ciphertext
  computation. These are the standard FHEVM assumptions on BSC testnet.
- **Contract owner.** The owner has no decryption rights, cannot move escrow funds, and cannot
  choose the winner. `close()` and `finalizeReveal()` are permissionless after the deadline, so
  anyone can complete an auction if the owner disappears. The owner's only role is convenience.
- **Escrow.** `SottoEscrow` is deployed inside the `SottoRFQ` constructor and only lets the RFQ
  move funds; direct calls are rejected.
- **Nym.** The mixnet hides network metadata against an adversary who does not observe both ends
  of a flow. A global passive adversary that sees the packet enter and leave the mixnet can still
  attempt timing correlation; cover traffic and delays make that harder, not impossible. Tunnel
  setup (topology fetch and the entry-gateway WebSocket) is clearnet by necessity; see
  [ROUTING.md](ROUTING.md).
- **The hosted web app.** The deployed browser app reads chain state through a same-origin
  `/api/rpc` route and the SDK's Sepolia key check through `/api/sepolia`; neither routes through
  the mixnet. The mixnet guarantee is made and tested by the Node reference client in
  `scripts/nym/`.

## Economic and protocol limits

- **Six bids per RFQ.** Six is the chosen, live-tested cap: the encrypted scoring loop measures
  11.0M HCU for 6 bids against the 20M limit. Larger auctions need batched or off-chain scoring.
- **Bounded inputs.** Weights are capped at 10,000, prices at 1e15 token units (1B tokens at 6
  decimals) and delivery times at 36,500 days, so the score cannot wrap `euint64`. Out-of-range
  bids are accepted by the transaction but can never win; an auction with no eligible bid resolves
  to `NO_WINNER` and refunds the buyer.
- **One bid per address per RFQ.** Sybil resistance (one seller, many wallets) is not solved
  on-chain. ERC-8004 identities plus stake are the intended direction.
- **Fixed scoring shape.** Score is `wPrice * price + wSpeed * deliveryDays`, with the budget as
  a hard gate. Other criteria would need new encrypted inputs.
- **Settlement on reveal.** `finalizeReveal` pays the winner when the index is revealed. There is
  no delivery proof or dispute window in the contract; buyers should use it for work they can
  verify.
- **KMS liveness.** Once any bid exists, closing and refunding need KMS public decryptions. A
  `Funded` zero-bid RFQ can be reclaimed by the buyer after the deadline without an additional KMS
  reveal proof; the one-time funding attestation is still required first, so a never-attested
  `Pending` deposit waits until the KMS is available.
- **Zero-budget RFQ.** A zero budget passes the funding check (`0 == 0`) and becomes `Funded`, but
  every valid bid needs `price >= 1`, so no bid can be eligible and the RFQ resolves to `NO_WINNER`
  with a zero refund. No funds are at risk; it only wastes bidder gas.
- **Budget probing across rounds.** A winning seller learns their price was at or below budget;
  losing sellers learn nothing about the budget. Repeated wins at different prices can narrow a
  range over time. Rate limits per buyer or fresh buyer addresses mitigate this; it is not
  prevented.
- **ERC-7984 safe-math.** An insufficient confidential transfer moves 0 rather than reverting.
  The escrow compares the moved amount with the requested amount (`FHE.eq`) and publishes the
  funding bit, so a short buyer is proven Unfunded instead of silently partial.
- **Testnet only.** BSC testnet RPC, Zama testnet relayer and KMS, and a faucet USDCMock behind
  cUSDCMock. Mainnet needs an external audit, an operator for the confidential settlement asset, and a
  relayer SLA.
- **No external audit.** The contracts have 27 passing tests and live runs, not a third-party
  audit.

## Mixnet cost

Measured on 2026-12-20, 2026-12-21 and 2026-12-22 (see [ROUTING.md](ROUTING.md)):

- Tunnel setup takes tens of seconds once per process.
- Each application call through the mixnet costs about 1 s for a read, 5 s for a relayer decrypt
  and 2 to 6 s for a transaction submission (medians vary with the exit and gateway).
- Bulk transfer tops out near 8 KiB/s (about 5 KiB/s effective), so the 4.57 MB FHE CRS is fetched
  once in ranged chunks and cached on disk (16 minutes cold, 70 chunks).
- `sdk.encrypt` over the public mixnet needs a responsive Sepolia endpoint. The SDK gives each
  `KMSGeneration` key-check POST 10 s; through the mixnet, `ethereum-sepolia-rpc.publicnode.com`
  aborted all four POSTs at 10 s and encrypt failed, while `sepolia.drpc.org` passed in 57.3 s
  (one POST aborted at 10 s and was retried; four parallel encrypts took 71.5 s in GATE D). A
  different mixnet exit can change the picture. See ROUTING.md section 5.
- A mixnet request can be left unanswered by the public mixnet. `createResilientFetch` bounds
  each attempt at 40 s and retries up to 3 times through the mixnet only; a stalled request can
  still cost up to about 2 minutes before the run fails visibly.
- The Nym client itself makes background node-set refresh calls to `validator.nymtech.net`; the
  fail-closed guard refuses them (3 in the passing GATE D run), which does not affect the tunnel.
- `mixFetch` abort rejects the promise but does not cancel the tunnel request.
- The Node tunnel keeps a handle alive after disconnect, so scripts exit explicitly.
