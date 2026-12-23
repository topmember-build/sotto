# Sotto audit log

Status: **internal swarm review, not an external audit.** Four parallel reviewer passes (contracts,
web app, Nym scripts, docs) ran on 2026-12-22. Every finding below was fixed, covered by a test or
live check where possible, and the hardened contracts were redeployed on BSC testnet on 2026-12-22.

- Hardened deployment: `SottoRFQ` `0x088a1c5d93a06fe43a28dfbf3b845d34e4a842d3`, `SottoEscrow`
  `0x6cE3F44522c5d0800ce3F209615ffb6Dab9c3dBE` (created inside the constructor).
- Tests: 27 passing (`npm test`): FHECounter 3, SottoRFQ 15, SottoEscrow 9.
- Live checks after redeploy: RFQ #0 (3 bids), RFQ #1 (6 bids), RFQ #2 (3 bids over the Nym mixnet);
  `npm run judge` passes 50 of 50; Leak Lens 9 of 9 vs 0 of 9.
- Trust assumptions and limits: [SECURITY.md](SECURITY.md), [THREAT_MODEL.md](THREAT_MODEL.md),
  [LIMITATIONS.md](LIMITATIONS.md), [PRIVACY.md](PRIVACY.md).

## Contract findings

| ID | Severity | Finding | Status | Fix | Evidence |
|---|---|---|---|---|---|
| C-01 | High | Unbounded `deliveryDays` and weights let `wPrice * price + wSpeed * days` wrap `euint64` to 0, so an absurd bid could score best. | Fixed | Encrypted range checks: `MAX_WEIGHT = 10,000`, `MAX_PRICE = 1e15`, `MAX_DAYS = 36,500`; worst case `1.0000000365e19 < 2^64 - 1`; `paramsOk` per RFQ and `eligible` per bid; out-of-range inputs can never win and resolve to `NO_WINNER` with a full refund. | `test/SottoRFQ.ts` overflow cases; `PROOF.md` section 1; redeployed bytecode 17,714 B. |
| C-02 | Medium | `FHE.fromExternal(0, "")` returned a plaintext zero, allowing a free zero bid or empty proof. | Fixed | Zero handles and empty proofs revert `BadHandles`; `price >= 1` and `deliveryDays >= 1` enforced under encryption. | `test/SottoRFQ.ts`: rejects zero handles and empty input proofs; zero-price and overflow bids never win. |
| C-03 | Low | Escrow deposit state was written after the external token call, and `finalizeReveal` set `revealed` before the index bound check. | Fixed | Effects before the external call (CEI) in `SottoEscrow.deposit`; `revealed` set after the `idx >= bidCount` check in `finalizeReveal`. | `contracts/SottoEscrow.sol`, `contracts/SottoRFQ.sol`; settlement and replay tests. |
| C-04 | Info | Public by design: bidder addresses, blocks, bid count, funding bit, winner index, winner address, gas and calldata sizes. | Documented | Stated in README, PRIVACY.md and LIMITATIONS.md; Nym layer hides the messenger, not the chain. | README disclosure matrix; `LIMITATIONS.md`. |

## Web app findings

| ID | Severity | Finding | Status | Fix |
|---|---|---|---|---|
| W-01 | Medium | Decrypted values could leak across RFQ lots when navigating between records. | Fixed | Per-RFQ remount. |
| W-02 | Medium | `/api/rpc` accepted arbitrary methods and large bodies. | Fixed | Read-method allowlist, 32 KiB body cap, best-effort rate limit; separate read-only `/api/sepolia` proxy for the SDK key check. |
| W-03 | Low | Buyer flow parsed the wrong source for the new RFQ id and did not surface attestation errors clearly. | Fixed | Reads the id from `RfqCreated`; surfaces attest errors. |
| W-04 | Low | Failed balance decryption could be treated as zero; block time was read from the client clock. | Fixed | A failed decrypt is never treated as zero; block timestamp used for deadlines. |
| W-05 | Low | Overlapping busy states, wallet listeners left attached after disconnect, ACL table overflow, transparent header, missing no-winner copy, hero refusal panel not labelled as illustration. | Fixed | Separate busy states; listeners detach; ACL table compacted to fit; opaque header; no-winner copy; panel labelled as illustration. |
| W-06 | Info | Input bounds in the UI could drift from the contract. | Fixed | UI bounds match `MAX_WEIGHT`, `MAX_PRICE` and `MAX_DAYS`. |

## Nym script findings

| ID | Severity | Finding | Status | Fix |
|---|---|---|---|---|
| N-01 | High | A retry could resend a raw transaction after broadcast, and a "nonce too low" response could be mistaken for success. | Fixed | `withTxRetry` never retries after broadcast; `createResilientFetch` maps only duplicate raw-tx broadcasts to their own hash and never treats a bare "nonce too low" as success. |
| N-02 | Medium | Denial checks could count any error as `NOT_ENTITLED`; unresolved app-phase sockets were not counted as bypasses. | Fixed | Denials count only on exact `NOT_ENTITLED`; the detector marks unresolved app-phase sockets as bypasses and handles pending sockets; offline bypass tests use a loopback server and exercise the real guard fetch. |
| N-03 | Medium | Transport loaded `.env` after reading `SEPOLIA_RPC_URL`; redirects to non-allowlisted hosts were not rejected; configured RPC host was not allowlisted automatically. | Fixed | Env loaded first; configured BSC RPC host allowlisted automatically; Request inputs preserved; redirects to non-allowlisted hosts rejected. |
| N-04 | Low | `warm-key.mjs`, `echo-ip.mjs` and `supervise.mjs` did not share the ready marker or guarded fetch; probe scripts could exit 0 on a bypass. | Fixed | Scripts print `[nym] TUNNEL_READY` and use the guarded fetch; `supervise.mjs` buffers stdout for split markers; probes exit nonzero on bypasses. |
| N-05 | Low | `latency.mjs` could exit 0 with missing samples; key fetch did not validate through the guard. | Fixed | Nonzero exit on missing samples or errors; key fetch validates through the guard and retries the key URL. |

## Docs and script findings

| ID | Severity | Finding | Status | Fix |
|---|---|---|---|---|
| D-01 | Low | Several docs carried pre-hardening numbers, old addresses, 6-bid wording and caveats. | Fixed | README, PROOF, ROUTING, ARCHITECTURE, PRIVACY, THREAT_MODEL, SECURITY, LIMITATIONS and STATUS corrected; all live evidence is from the 2026-12-22 deployment. |
| D-02 | Low | `.env.example`, default RPC and package metadata were inconsistent. | Fixed | `.env.example` has no em dash and adds `SEPOLIA_RPC_URL`; Hardhat default RPC aligned to publicnode; package metadata and `artifact-size` script added. |

## What is not covered

- **No external audit.** This is a solo internal review. A production deployment needs an
  independent audit of `SottoRFQ.sol`, `SottoEscrow.sol` and the FHEVM integration.
- **Trust assumptions remain:** Zama KMS threshold network for public and user decryptions, the
  relayer for input proofs, and the FHEVM coprocessor, the standard FHEVM assumptions on BSC
  testnet. See [THREAT_MODEL.md](THREAT_MODEL.md).
- **No mainnet deployment**, no delivery proof or dispute window, no seller identity or bond, and
  the hosted web app reads chain state through same-origin `/api/rpc` (clearnet), while the Node
  reference client is the tested mixnet path. See [MAINNET.md](MAINNET.md) and
  [LIMITATIONS.md](LIMITATIONS.md).

## Re-run the checks

```sh
npm test
npm run judge
npm run leak-lens
node --test scripts/nym/bypass.test.mjs scripts/nym/fhe-key.test.mjs
```
