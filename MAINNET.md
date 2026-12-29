# Sotto mainnet readiness

Status: **BSC testnet only.** No mainnet deployment and no external audit. This file states what is
ready, what a mainnet auction would cost in gas at measured usage, and what is still missing.

## What is ready

| Item                              | State                                                                                                                                                                                        | Evidence                                                                        |
| --------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| Contracts                         | `SottoRFQ` 17,714 B and `SottoEscrow` 7,062 B runtime, both under EIP-170 (24,576 B). No proxy, no upgrade path, no owner withdrawal or pause.                                               | `npm run artifact-size`; `contracts/SottoRFQ.sol`, `contracts/SottoEscrow.sol`. |
| Tests                             | 27 passing: encrypted scoring, budget gate, overflow bounds, zero-handle rejection, forged proof and replay rejection, atomic settlement, NO_WINNER refund, zero-bid reclaim, ACL blindness. | `npm test`; `PROOF.md` section 1.                                               |
| Live behaviour                    | Three funded RFQs settled on BSC testnet, including the 6-bid maximum and a complete RFQ over the Nym mixnet.                                                                                | `PROOF.md` section 2; `evidence/live/`, `evidence/nym/`.                        |
| Live judge check                  | 50 of 50 checks pass with no wallet.                                                                                                                                                         | `npm run judge`.                                                                |
| Leak Lens                         | Same auction leaks 9 of 9 secret values on the public baseline and 0 of 9 on Sotto.                                                                                                          | `npm run leak-lens`; `evidence/leak-lens/report.md`.                            |
| Internal review (not third-party) | High, medium and low findings fixed, tested and redeployed on 2026-12-22.                                                                                                                    | [AUDIT.md](AUDIT.md).                                                           |
| CI                                | Windows, Unix and web jobs pass on every push.                                                                                                                                               | `.github/workflows/main.yml`.                                                   |
| Docs                              | README, PROOF, ROUTING, PRIVACY, THREAT_MODEL, SECURITY, LIMITATIONS, AUDIT, MAINNET.                                                                                                        | Repository root.                                                                |

## Gas per auction, measured on the hardened deployment

Live gas from the hardened BSC testnet runs (`PROOF.md` section 2). A 6-bid auction is the contract
maximum. Buyer setup is mint plus `setOperator`; the shield step is a separate SDK transaction whose
gas was not recorded (about 8.6 s in the live run).

| Step                                                                        |       3-bid RFQ #0 |               6-bid RFQ #1 |
| --------------------------------------------------------------------------- | -----------------: | -------------------------: |
| Deploy `SottoRFQ(cUSDCMock)` (one-time, embeds `SottoEscrow`)               |          5,629,582 |                  5,629,582 |
| Buyer `createRfq`                                                           |          1,306,385 |                  1,263,888 |
| `attestFunding` (permissionless)                                            |            398,437 |                    398,473 |
| `submitBid` each                                                            | 690,559 to 705,161 |         690,547 to 705,173 |
| `close()`                                                                   |          1,046,546 |                  1,850,347 |
| `finalizeReveal()` and settlement                                           |          1,216,722 |                  1,216,722 |
| **Auction total (excluding deploy and buyer setup)**                        |      **6,056,903** | **8,872,712 to 8,960,468** |
| Buyer setup (`mint` 52,587 + `setOperator` 31,334; shield gas not recorded) |            83,921+ |                    83,921+ |

## Cost per auction at BSC mainnet prices

Assumptions, observed on 2026-12-23: BSC mainnet gas price `0.05 gwei` (read from
`bsc-dataseed.binance.org`) and BNB at `$451.57` (CoinGecko). Costs scale linearly with gas price
and BNB price. They cover L1 gas only; FHEVM coprocessor, relayer and KMS costs are not priced here
and depend on Zama's mainnet terms.

| Gas price | 3-bid auction |    6-bid auction |
| --------: | ------------: | ---------------: |
| 0.05 gwei |         $0.14 |            $0.20 |
|  0.1 gwei |         $0.27 |            $0.40 |
|    1 gwei |         $2.74 |   $4.01 to $4.05 |
|    3 gwei |         $8.21 | $12.02 to $12.14 |

For comparison, a single 6-bid `close()` used 11,004,256 HCU of the 20,000,000 HCU transaction
limit (depth 2,114,000 of 5,000,000). Settlement used 1,334,096 HCU. The 6-bid cap is set by the
FHEVM HCU ceiling, not by gas.

## Deployment checklist for a production chain

1. **Production FHEVM.** Confirm Zama's FHEVM contracts, KMS, relayer and coprocessor are live on
   the target chain. Sotto is deployed on BSC testnet (chain 97); FHEVM was not live on BSC mainnet
   at the time of writing.
2. **Production settlement asset.** Replace `cUSDCMock` with a production ERC-7984 confidential
   token that has liquidity and a relayer SLA. `cUSDCMock` is a test asset and there is no cUSDT
   on BSC testnet.
3. **External audit.** Commission an independent review of `SottoRFQ.sol`, `SottoEscrow.sol` and
   the FHEVM integration. [AUDIT.md](AUDIT.md) is an internal review, not a third-party audit.
4. **Deploy and verify.** Deploy `SottoRFQ(confidentialToken)`; the constructor creates and wires
   `SottoEscrow`. Verify source on the explorer. Record the pair and the token address.
5. **Update the judge check.** Point `scripts/judge.mjs` at the new deployment and rerun it until
   every check passes. Run `npm test` and the Nym tests.
6. **Production frontend.** Set the RPC and chain env, keep the read-only `/api/rpc` allowlist,
   and decide whether the hosted app should route through a server-side mixnet proxy or continue
   to document that only the Node reference client uses the mixnet.
7. **Operations.** Monitor KMS and relayer liveness, RPC health and tunnel setup failures. Keep a
   runbook for a stalled KMS public decryption after bids exist (closing and refunding need it).
8. **Risk and legal review.** Procurement and sanctions rules, seller onboarding, dispute terms
   and data-retention policy for the frontend and logs.

## What is still missing before mainnet

| Gap                                      | Why it matters                                                                                              | Current state                                                                        |
| ---------------------------------------- | ----------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| External audit                           | Real funds would sit in `SottoEscrow`.                                                                      | Not started; internal review only.                                                   |
| Production FHEVM on the target chain     | The contracts call FHEVM precompiles and the KMS.                                                           | BSC testnet only.                                                                    |
| Production confidential settlement asset | `cUSDCMock` is a mock with an open faucet.                                                                  | Testnet mock; no cUSDT.                                                              |
| Seller identity and bond                 | One operator can bid from many wallets and take several of the six slots.                                   | One bid per address; ERC-8004 identity plus stake is the intended direction.         |
| Delivery proof and dispute window        | `finalizeReveal` pays the winner at reveal; the buyer must use it for work they can verify.                 | No delivery proof or dispute path in the contract.                                   |
| Network privacy for the hosted app       | The Node reference client uses the Nym mixnet; the hosted browser app reads through same-origin `/api/rpc`. | Documented in ROUTING.md and LIMITATIONS.md.                                         |
| Bid-count and timing leakage             | Bidder addresses, blocks and bid count are public.                                                          | Disclosed in LIMITATIONS.md; the mixnet hides the IP-to-address link, not the chain. |
| KMS liveness                             | Once a bid exists, closing and refunding need KMS public decryptions.                                       | A `Funded` zero-bid RFQ can be reclaimed without an additional KMS reveal proof.     |
| Mainnet monitoring and incident response | A stalled relayer or RPC can strand an auction.                                                             | No mainnet operations yet.                                                           |

## Mainnet readiness against the Zama rubric

| Criterion              | Where it stands                                                                                              | Evidence                                       |
| ---------------------- | ------------------------------------------------------------------------------------------------------------ | ---------------------------------------------- |
| Use case               | Sealed-bid procurement where public budgets and losing bids destroy the price; new category for FHE.         | README "Why Sotto exists"; Leak Lens.          |
| Confidentiality design | Disclosure matrix, ACL truth table, live `NOT_ENTITLED` denials, proof-of-funds bit, Leak Lens.              | README, PRIVACY.md, THREAT_MODEL.md, PROOF.md. |
| Functionality          | Live on BSC testnet; 3 funded RFQs; 6-bid maximum; mixnet RFQ; 50/50 judge checks.                           | PROOF.md, `npm run judge`.                     |
| UX                     | Buyer, seller and observer consoles; no-wallet ledger; role-aware actions; sealed chips; ACL table.          | Live app, README "Try it now".                 |
| Mainnet readiness      | Contracts, tests, internal review log, CI, gas and cost model, deployment checklist and explicit gaps above. | This file, AUDIT.md, PROOF.md.                 |

## Honest summary

The contracts and evidence are mainnet-shaped: small, non-upgradeable, tested, measured and
documented. The things that block a mainnet launch are the things a hackathon build cannot supply
alone: an external audit, Zama's production FHEVM on the target chain, a real confidential
settlement asset, seller identity, and a delivery or dispute path. This file states them instead
of hiding them.
