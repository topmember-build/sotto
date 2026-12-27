# Sotto threat model

What Sotto protects, from whom, and where the protection stops. The measured facts behind each
mitigation are in [PROOF.md](PROOF.md) and [ROUTING.md](ROUTING.md); the full list of residual
leaks is in [LIMITATIONS.md](LIMITATIONS.md).

## 1. Assets

| Asset                                   | Who should learn it     | Who must not                                                     |
| --------------------------------------- | ----------------------- | ---------------------------------------------------------------- |
| Buyer's budget                          | Buyer                   | Sellers, owner, public                                           |
| Scoring weights                         | Buyer                   | Sellers, owner, public                                           |
| A losing bid (price, delivery days)     | The seller who wrote it | Buyer, other sellers, owner, public, forever                     |
| The winning bid's price                 | Buyer, winning seller   | Losing sellers, owner, public                                    |
| Link between a wallet and an IP address | Nobody                  | RPC providers, relayers, chain observers with network visibility |

The winner's address, the bid count, the deadline, the funding bit and the winner index are public
by design.

## 2. Adversaries and what they learn

### 2.1 Public chain observer (reads BSC testnet only)

Learns: contract addresses, RFQ count, buyer address, deadline, bid count, each bidder address and
the block of each bid, the funding bit, the winner index and winner address, settlement events, gas
used, and the ciphertext handles of budget, weights and bids.

Does not learn: any budget, weight, price or delivery time from the ciphertexts themselves. The
only handles ever made publicly decryptable are `fundingOk` (one bit per RFQ) and `winnerIdx` (one
small integer per RFQ), both by explicit `FHE.makePubliclyDecryptable` calls. A public decryption
attempt on any other handle is refused by the relayer (`NOT_ENTITLED`), which the live runs check.

Not hidden from this adversary: wallet addresses and timing. They are public chain data. The mixnet
layer addresses the link between those addresses and network identity, not the addresses themselves.

### 2.2 Losing seller

Sees their own bid and the public record. Can attempt to decrypt the winning price, other losing
bids, the budget and the weights. On-chain ACL (`isPriceReadable`, `isBudgetReadable`) denies every
one of those, and the relayer returns `NOT_ENTITLED`; this is checked live for each category.

Can infer only from the outcome: they did not win, and they can see who did. They do not learn
whether their own price was within budget, whether it lost on price or on delivery time, or what
the winner bid.

### 2.3 Winning seller and buyer

Each can read the winning price (ACL granted at `finalizeReveal`) and their own data. Neither can
read any losing bid or, for the winning seller, the budget or weights. The buyer already knows
their own budget and weights. The escrow holds ACL on the winning price and the budget ciphertext
to compute settlement; it never decrypts either.

### 2.4 Platform owner (deployer of `SottoRFQ`)

The owner is an ordinary address with no decryption rights, no ability to move escrow funds, no
ability to choose the winner, and no upgrade path. `attestFunding`, `close` and `finalizeReveal`
are permissionless: each verifies a KMS proof on-chain or computes deterministically, so any
address can relay them. If the owner disappears, sellers can still bid and anyone can close and
settle. The live runs include real relayer denials for the owner reading the winning amount, a
losing bid and the budget.

The owner can refuse to pay gas for relays; that costs liveness convenience only.

### 2.5 Zama relayer and KMS, and the RPC provider

- The relayer sees input ciphertexts and proofs during `encrypt`, and sees which handles a wallet
  asks to decrypt. It does not hold decryption keys; decryption is performed by the threshold KMS
  and refused without ACL rights.
- The KMS threshold network performs public and user decryptions. Fewer than the threshold share
  holders learn nothing; a threshold collusion is outside the model (standard FHEVM assumption).
- The RPC provider sees every read, transaction submission and receipt poll a wallet makes,
  including the wallet's IP address and the timing relative to the bid's block.

Against this adversary, the mixnet client in `scripts/nym/` is the mitigation: RPC, relayer, S3 and
Sepolia verification traffic all leave through the Nym mixnet, and a socket-level detector fails
any run with a direct connection during the application phase. The exit node sees the request but
not the originating IP; the RPC and relayer see an exit address shared with other mixnet users.
This raises correlation cost; it does not make correlation impossible for an adversary who sees
both ends. See [ROUTING.md](ROUTING.md) section 10.

The hosted web app does not use the mixnet; a browser user who needs this property should use the
reference client or a deployment where the browser talks to a local Nym client. This is stated in
the app's own documentation.

### 2.6 Malicious buyer

- **Underfunded RFQ.** The escrow compares what actually moved with the requested budget under FHE
  (`FHE.eq`) and publishes only that bit. If short, the RFQ becomes `Unfunded`: no bids, no close,
  no claim on any funds, and other RFQs' escrow funds are untouched (tested).
- **Refund abuse.** A funded RFQ with bids cannot be reclaimed; only `close()` can finish it, and
  either the winner is paid or the buyer is refunded the full budget. `reclaimEmpty` is buyer-only,
  after the deadline, and only with zero bids.
- **Malformed weights.** Weights are encrypted, so the contract cannot revert on them. It computes
  an encrypted `paramsOk` (`wPrice <= 10,000` and `wSpeed <= 10,000`); if false, no bid can be
  eligible, `close()` yields `NO_WINNER`, and the buyer is refunded in full. A buyer can only hurt
  their own auction this way.
- **Budget probing across rounds.** A buyer cannot learn bids, but sellers can learn from outcomes:
  a winning seller learns their price was at or below the budget for that round. A seller who bids
  in several RFQs from the same buyer across different prices can narrow the budget range over
  time. Sotto does not prevent this on-chain. Mitigations are operational: separate buyer
  identities per sensitive round, a per-buyer RFQ cadence limit, or posting a coarse public budget
  band where that is acceptable. Recorded as a residual risk.

### 2.7 Malicious seller

- **Sybil bids.** `submitBid` allows one bid per address, so one operator with several funded
  wallets can occupy up to six slots and crowd out honest sellers. There is no stake or identity
  gate on-chain. The intended direction is ERC-8004 identity plus a seller bond; neither is
  deployed. Recorded as an open limitation.
- **Score overflow / absurd delivery time.** An unbounded `deliveryDays` or weight could make
  `wPrice * price + wSpeed * days` wrap modulo `2^64` to a tiny score. Mitigated by encrypted range
  checks (`MAX_WEIGHT = 10,000`, `MAX_PRICE = 1e15`, `MAX_DAYS = 36,500`): out-of-range bids are
  stored but never eligible. Tested with the exact wrap construction.
- **Zero-price bid or free zero proof.** `FHE.fromExternal(0, "")` returns a plaintext zero, so a
  `(0, 0)` bid could win for free. Mitigated by rejecting zero handles and empty input proofs
  (`BadHandles`) and requiring `price >= 1` and `days >= 1` under encryption. Tested.
- **Copying another bid.** Ciphertext handles and input proofs are public once a bid lands. An
  attacker cannot reuse another seller's proof from a different address: FHEVM input proofs bind
  the ciphertext to the contract and the encrypting user, and `FHE.fromExternal` rejects a proof
  presented by anyone else.
- **Bid after the deadline.** Rejected on `block.timestamp >= deadline`.
- **Bidder is the buyer.** Rejected (`BuyerCannotBid`).

### 2.8 Compromised or malicious frontend

The web app is static pages plus the read-only `/api/rpc` and `/api/sepolia` proxies. It holds no
keys and has no database; the only server memory is the per-instance rate-limit bucket table for
the proxies. A modified
frontend could lie about what it displays or ask a wallet to sign a different transaction; users
should verify contract addresses and calldata. The contracts do not trust the frontend: encryption
is verified by input proofs, decryptions by KMS signatures, and state by the chain.

## 3. Contract-level attacks and mitigations

| Attack                                               | Mitigation                                                                                                                               | Evidence                                                                 |
| ---------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| Forged funding or reveal proof                       | `FHE.checkSignatures` over the KMS proof, plus handle equality with the expected handle                                                  | `SottoEscrow.ts`, `SottoRFQ.ts`; live `attestFunding` / `finalizeReveal` |
| Proof replay (attest twice, reveal twice)            | `FundingAlreadyResolved`, `AlreadyRevealed` one-shot flags                                                                               | tests                                                                    |
| Handle substitution (prove a different bit or index) | `handles[0]` must equal `escrow.fundingHandle(id)` or the RFQ's `winnerIdx` handle                                                       | tests                                                                    |
| Winner index out of range                            | `idx >= bidCount` reverts; `NO_WINNER` takes the refund path                                                                             | tests                                                                    |
| Settlement underflow on change                       | Winner is always budget-gated (`price <= budget`), so `amount - price >= 0`                                                              | tests                                                                    |
| Score overflow via delivery time or weights          | Encrypted range checks at creation and bid time (`MAX_WEIGHT`, `MAX_PRICE`, `MAX_DAYS`); ineligible inputs can never win                 | `SottoRFQ.ts` (overflow construction)                                    |
| Free zero bid / empty input proof                    | Zero handles and empty proofs revert `BadHandles`; `price >= 1` and `days >= 1` are enforced under encryption                            | `SottoRFQ.ts`                                                            |
| Reentrancy during deposit or settlement              | Deposit writes `Pending` before the token call; `settle` and `refund` write `Settled` before transfers; non-`Funded` states are rejected | tests (`SottoEscrow.ts`)                                                 |
| Direct escrow calls                                  | `onlyRfq` on every mutating function                                                                                                     | tests                                                                    |
| Claims on an unfunded RFQ                            | `Unfunded` block on bid, close, reclaim, settle and refund                                                                               | tests                                                                    |
| Zero-bid lockup                                      | `reclaimEmpty` after deadline, buyer only                                                                                                | tests                                                                    |
| Owner front-running or censorship                    | No privileged function; all settlement steps are permissionless and deterministic or proof-verified                                      | contract review, `SottoRFQ.sol`                                          |
| Two bids from one wallet                             | `AlreadyBid` scan (bounded by 6)                                                                                                         | tests                                                                    |
| Seventh bid                                          | `AuctionFull` at `MAX_BIDS = 6`                                                                                                          | tests                                                                    |

## 4. Out of scope and trust assumptions

- Correctness of the FHEVM coprocessor, KMS threshold cryptography, the Zama relayer, and
  `cUSDCMock` as deployed on BSC testnet.
- BSC consensus and the public RPC providers' availability.
- Nym mixnet cryptography and the honesty of entry, mix and exit nodes against a global passive
  adversary.
- Mainnet readiness: the contracts are testnet-deployed and unaudited. A mainnet launch needs an
  external audit, a production confidential settlement asset, a relayer SLA and the seller
  identity / bond work above.
- Metadata beyond IP addresses: on-chain timing, wallet funding trails and gas patterns remain
  visible. Mixing or fresh wallets for funding are complementary tools, not part of Sotto.
