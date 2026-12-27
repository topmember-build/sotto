# Sotto architecture

Sotto is three layers that each hide a different thing:

| Layer                                 | Where it runs                      | What it hides                                                                       |
| ------------------------------------- | ---------------------------------- | ----------------------------------------------------------------------------------- |
| Contracts (`SottoRFQ`, `SottoEscrow`) | BNB Smart Chain testnet (chain 97) | The numbers: budget, weights, losing bids, winning amount.                          |
| Mixnet client (`scripts/nym/`)        | Node reference client              | The messenger: which IP address sent which read, encryption, bid or decryption.     |
| Web app (`web/`)                      | Next.js on Vercel, browser wallet  | Presentation: sealed chips, role-aware decryption, an observer view with no wallet. |

The web app is a showcase client; the mixnet guarantee is made by the Node reference client
that drives the same SDK and contracts. See [ROUTING.md](ROUTING.md) for that boundary.

## 1. Contracts

```
                 createRfq(encBudget, encWPrice, encWSpeed, proof, deadline)
   buyer ───────────────────────────────────────────────────────────────► SottoRFQ
                                                                             │
                                          escrow.deposit(id, buyer, budget)  │  (same ciphertext)
                                                                             ▼
   cUSDCMock ── confidentialTransferFrom ──────────────────────────────► SottoEscrow
                                                                             │
                     fundingOk = FHE.eq(transferred, amount)  (public bit)   │
                                                                             ▼
   anyone ── attestFunding(id, handle, cleartext, proof) ─────────────► SottoRFQ
                     FHE.checkSignatures, true => Funded, bidding opens
                                                                             │
   sellers ── submitBid(encPrice, encDays, proof) ─────────────────────► SottoRFQ   (up to 6)
                                                                             │
   anyone ── close(id) after deadline ─────────────────────────────────► SottoRFQ
                     score = wPrice * price + wSpeed * days, within = price <= budget
                     argmin under FHE, only winnerIdx made publicly decryptable
                                                                             │
   KMS public-decrypts winnerIdx (or NO_WINNER), anyone relays:
   anyone ── finalizeReveal(id, handle, cleartext, proof) ─────────────► SottoRFQ
                     FHE.checkSignatures, allow(winning.price, buyer/winner/escrow)
                     escrow.settle(id, winner, winning.price)
                                                                             ▼
                                                      SottoEscrow pays winner, refunds change to buyer
```

### 1.1 SottoRFQ

- `MAX_BIDS = 6`, `NO_WINNER = 255` (uint8 max). Six is the chosen, live-tested cap: a 6-bid
  `close()` measures 11.0M HCU against the 20M HCU per-transaction limit.
- Input bounds keep the encrypted score inside `euint64`: `MAX_WEIGHT = 10_000`, `MAX_PRICE = 1e15`
  (6-decimal units), `MAX_DAYS = 36_500`. Worst-case score is `1.0000000365e19 < 2^64 - 1`.
- State per RFQ: `buyer`, encrypted `budget`, `wPrice`, `wSpeed`, `bestScore`, `winnerIdx`, plus
  public `deadline`, `bidCount`, `funding` (`Pending`, `Funded`, `Unfunded`), `closed`, `revealed`,
  `winnerIndex`, `winner`.
- `owner` is the deployer. It has no decryption rights and no privileged path over funds or
  outcomes. Its only role in the UI is convenience: it pays gas for permissionless relays.
- `token` and `escrow` are immutable. `escrow` is created in the constructor so it cannot be
  swapped.
- `createRfq`: deadline must be in the future. Rejects zero handles and empty input proofs
  (`BadHandles`), converts encrypted inputs with `FHE.fromExternal`, computes an encrypted
  `paramsOk` (both weights `<= MAX_WEIGHT`), allows `this` and the buyer on budget and weights,
  allows the escrow on the budget, calls `escrow.deposit(id, msg.sender, budget)`. The RFQ and the
  escrow therefore hold the same ciphertext handle, not two copies. An RFQ with out-of-range
  weights can never have an eligible bid and resolves to `NO_WINNER`.
- `attestFunding`: permissionless. Checks that the single handle equals `escrow.fundingHandle(id)`,
  verifies the KMS proof with `FHE.checkSignatures`, decodes a `bool`. `true` sets `Funded`, `false`
  sets `Unfunded`. One-shot. An `Unfunded` RFQ has no bids, no close and no claim on any funds.
- `submitBid`: requires `Funded`, before deadline, `bidCount < 6`, sender is not the buyer and has
  not bid before. Rejects zero handles and empty proofs. Computes an encrypted `eligible` bit
  (`1 <= price <= MAX_PRICE` and `1 <= deliveryDays <= MAX_DAYS`). Grants the seller ACL on their
  own price and delivery days only.
- `close`: permissionless after the deadline, requires `Funded` and at least one bid. Fixed loop
  over `bidCount`, no data-dependent branching:
  - `score = wPrice * price + wSpeed * days` (all `euint64`, bounded so it cannot wrap);
  - `withinBudget = FHE.le(price, budget)`;
  - `eligible = paramsOk AND bid.eligible AND withinBudget`;
  - `better = eligible AND (score < bestScore)`;
  - `bestScore = select(better, score, bestScore)`, `winnerIdx = select(better, i, winnerIdx)`.
  - Starts from `bestScore = type(uint64).max` and `winnerIdx = NO_WINNER`. Strict `<` means an
    exact score tie goes to the earlier bid. If no bid is eligible, `NO_WINNER` survives.
  - `FHE.makePubliclyDecryptable(winnerIdx)` is the only public decryption right `SottoRFQ` ever
    grants. System-wide the other public value is the escrow's funding bit.
- `finalizeReveal`: permissionless. Requires `closed`, not yet revealed, and the handle equals the
  `winnerIdx` handle. Verifies the KMS proof, decodes the index:
  - `NO_WINNER` refunds the buyer through `escrow.refund`;
  - an index `>= bidCount` reverts with `UnknownWinnerIndex`;
  - otherwise stores `winner`, grants `winning.price` ACL to buyer, winning seller and escrow
    (never to the owner, never to the public), then calls `escrow.settle`. Settlement is atomic in
    the same transaction as the verified reveal.
- `reclaimEmpty`: buyer-only. After the deadline, only when `Funded`, not closed and `bidCount == 0`.
  Marks the RFQ closed with no winner and refunds the full budget. With bids present, `close()`
  must run instead, so refunds cannot race a live auction.
- Views: `getRfq`, `getBid`, `winnerPriceHandle`, `isPriceReadable`, `isBudgetReadable`. The last
  two read the on-chain ACL directly, which is how the "owner is blind" claim is checked live.

### 1.2 SottoEscrow

- `token` and `rfq` immutable; every mutating function is `onlyRfq`.
- `Deposit`: `buyer`, encrypted `amount` (the budget handle), encrypted `fundingOk`, and
  `state` (`None=0`, `Pending=1`, `Funded=2`, `Unfunded=3`, `Settled=4`).
- `deposit`: checks-effects-interactions: writes `buyer`, `amount` and `Pending` before the
  external call, so a re-entrant deposit for the same RFQ sees `Pending` and reverts. Lends the
  token transient ACL on the amount, calls `confidentialTransferFrom(buyer, escrow, amount)`,
  computes `ok = FHE.eq(transferred, amount)`, makes `ok` publicly decryptable (with `allowThis`
  for the escrow) and stores it. ERC-7984 safe-math moves either the full amount or zero, so `ok`
  is exact: 1 means the budget is fully escrowed, 0 means nothing moved.
- `markFunding`: called by the RFQ only after the KMS proof checked out. `Pending -> Funded` or
  `Unfunded`.
- `settle`: requires `Funded`, marks `Settled` before transfers, pays the winner the winning price,
  computes `change = amount - winningPrice` under FHE and pays the buyer. The budget gate in
  `close()` guarantees `price <= budget`, so the subtraction cannot underflow.
- `refund`: requires `Funded`, marks `Settled`, returns the full budget to the buyer.
- Views: `getDeposit`, `fundingHandle`.

### 1.3 Ciphertext ACL summary

| Ciphertext               |   Contract (this)    |          Buyer          |      Winning seller       | Any seller (own bid) |                  Escrow                   | Owner  |            Public            |
| ------------------------ | :------------------: | :---------------------: | :-----------------------: | :------------------: | :---------------------------------------: | :----: | :--------------------------: |
| Budget                   |         yes          |           yes           |            no             |         n/a          |                    yes                    | **no** |              no              |
| Weights                  |         yes          |           yes           |            no             |         n/a          |                    no                     | **no** |              no              |
| Bid price, delivery days |         yes          |           no            | winner only, after reveal |     own bid only     |                    no                     | **no** |              no              |
| `eligible` / `paramsOk`  |         yes          |           no            |            no             |          no          |                    no                     | **no** |              no              |
| `fundingOk` bit          | no (escrow holds it) |           no            |            no             |          no          |         yes (escrow computes it)          |   no   | **yes (KMS public decrypt)** |
| `winnerIdx`              |         yes          |           no            |            no             |          no          |                    no                     |   no   | **yes (KMS public decrypt)** |
| `change`                 |        escrow        | no (paid as a transfer) |            no             |          no          | yes (persistent) + transient token access |   no   |              no              |

## 2. Lifecycle

```
createRfq ──► Pending funding ──attestFunding(true)──► Funded / open for bids
                    │                                       │
                    └─attestFunding(false)─► Unfunded       ├─ submitBid x N (N <= 6, before deadline)
                     (dead, no funds moved)                 │
                                                            ▼
                                          deadline passes, close() (FHE scoring)
                                                            │
                     KMS public-decrypts winnerIdx, finalizeReveal()
                                                            │
                       ┌────────────────────────────────────┼──────────────────────────┐
                       ▼                                    ▼                          ▼
              winner exists: pay winner,            NO_WINNER: refund          no bids at deadline:
              refund encrypted change               full budget               buyer reclaimEmpty()
```

## 3. Clients

### 3.1 Zama FHE SDK (`@zama-fhe/sdk@3.9.2`)

- `sdk.encrypt` produces ciphertext handles and an input proof through the relayer using the FHE
  public key and CRS.
- `sdk.createWrappedToken(CUSDCMOCK)` shields public USDCMock into cUSDCMock and reads
  confidential balances.
- `sdk.decryption.decryptValues` is user decryption (buyer, winning seller, own bid). The relayer
  refuses wallets without ACL rights with `NOT_ENTITLED`.
- `sdk.decryption.decryptPublicValues` fetches the KMS-signed clear values and proof for the
  funding bit and the winner index, which the caller relays on-chain.
- The SDK checks the key and CRS digests against `KMSGeneration` on Sepolia
  (`bscTestnet.keyVerification.chain`), so Sepolia RPC is a real dependency of encryption.

### 3.2 Mixnet reference client (`scripts/nym/`)

- `transport.mjs`: arms the bypass detector, brings the smolmix tunnel up, switches to the app
  phase, replaces `globalThis.fetch` with a fail-closed wrapper (allowlisted HTTPS hosts go to
  `mixFetch`, `data:` goes to the real fetch, everything else throws `ClearnetBlockedError`), and
  returns a viem transport `http(url, { fetchFn: resilient, timeout: 150_000, retryCount: 0 })`
  where `resilient` bounds each mixnet attempt at 40 s and retries it up to 3 times through
  `mixFetch` (duplicate raw-tx broadcasts map to their own hash).
- `bypass-detector.mjs`: subscribes to `node:diagnostics_channel` `net.client.socket`; any
  app-phase socket outside the setup endpoints is a bypass and `assertClean()` throws.
- `supervise.mjs`: fresh-process retry only when the tunnel never becomes ready.
- `fhe-key.mjs`: ranged fetch (64 KiB chunks) of the public key and CRS over the mixnet, digest
  verification, disk cache, per-chunk retry.
- `latency.mjs`, `rfq-e2e.mjs`: the measured runs in `evidence/nym/`.
- Details and numbers: [ROUTING.md](ROUTING.md).

### 3.3 Web app (`web/`)

- Next.js 16 App Router, React 19, viem 2.55, `@zama-fhe/sdk` 3.9.2. No database, no accounts, no
  custodian.
- Routes: `/` landing, `/buyer` console, `/seller` console, `/observer` public ledger,
  `/rfq/[id]` full RFQ record with role-aware actions, `/api/rpc` and `/api/sepolia` bounded
  read-only JSON-RPC passthroughs (per-instance rate-limit table is the only server memory).
- COOP `same-origin` and COEP `require-corp` headers are set for the SDK's WASM/SharedArrayBuffer
  needs. `next.config.ts` also sends `X-Frame-Options: DENY`, `Referrer-Policy`,
  `Permissions-Policy`, a `frame-ancestors 'none'` CSP, and disables `X-Powered-By`.
- Chain state comes from `/api/rpc`; the browser app does not route through the mixnet. Stated in
  [ROUTING.md](ROUTING.md) section 2.

## 4. Toolchain

- Solidity 0.8.27, `@fhevm/solidity@0.14.9`, Hardhat 3 with `@fhevm/hardhat-plugin-v3`, preset
  `bscTestnet` (chain 97, gateway chain 10901, Sepolia key verification).
- Settlement asset: cUSDCMock `0xbD875FBC6048461f703691793049Da082CeF9e78`; faucet USDCMock
  `0xF468c93b4F9c5Fc72698d0674B7C5c61ceD124DC`.
- Deployed: `SottoRFQ` `0x088a1c5d93a06fe43a28dfbf3b845d34e4a842d3`, `SottoEscrow`
  `0x6cE3F44522c5d0800ce3F209615ffb6Dab9c3dBE` (runtime 17,714 B and 7,062 B).
