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

| ID   | Severity | Finding                                                                                                                           | Status     | Fix                                                                                                                                                                                                                                                          | Evidence                                                                                                 |
| ---- | -------- | --------------------------------------------------------------------------------------------------------------------------------- | ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------- |
| C-01 | High     | Unbounded `deliveryDays` and weights let `wPrice * price + wSpeed * days` wrap `euint64` to 0, so an absurd bid could score best. | Fixed      | Encrypted range checks: `MAX_WEIGHT = 10,000`, `MAX_PRICE = 1e15`, `MAX_DAYS = 36,500`; worst case `1.0000000365e19 < 2^64 - 1`; `paramsOk` per RFQ and `eligible` per bid; out-of-range inputs can never win and resolve to `NO_WINNER` with a full refund. | `test/SottoRFQ.ts` overflow cases; `PROOF.md` section 1; redeployed bytecode 17,714 B.                   |
| C-02 | Medium   | `FHE.fromExternal(0, "")` returned a plaintext zero, allowing a free zero bid or empty proof.                                     | Fixed      | Zero handles and empty proofs revert `BadHandles`; `price >= 1` and `deliveryDays >= 1` enforced under encryption.                                                                                                                                           | `test/SottoRFQ.ts`: rejects zero handles and empty input proofs; zero-price and overflow bids never win. |
| C-03 | Low      | Escrow deposit state was written after the external token call, and `finalizeReveal` set `revealed` before the index bound check. | Fixed      | Effects before the external call (CEI) in `SottoEscrow.deposit`; `revealed` set after the `idx >= bidCount` check in `finalizeReveal`.                                                                                                                       | `contracts/SottoEscrow.sol`, `contracts/SottoRFQ.sol`; settlement and replay tests.                      |
| C-04 | Info     | Public by design: bidder addresses, blocks, bid count, funding bit, winner index, winner address, gas and calldata sizes.         | Documented | Stated in README, PRIVACY.md and LIMITATIONS.md; Nym layer hides the messenger, not the chain.                                                                                                                                                               | README disclosure matrix; `LIMITATIONS.md`.                                                              |

## Web app findings

| ID   | Severity | Finding                                                                                                                                                                                    | Status | Fix                                                                                                                                |
| ---- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------ | ---------------------------------------------------------------------------------------------------------------------------------- |
| W-01 | Medium   | Decrypted values could leak across RFQ lots when navigating between records.                                                                                                               | Fixed  | Per-RFQ remount.                                                                                                                   |
| W-02 | Medium   | `/api/rpc` accepted arbitrary methods and large bodies.                                                                                                                                    | Fixed  | Read-method allowlist, 32 KiB body cap, best-effort rate limit; separate read-only `/api/sepolia` proxy for the SDK key check.     |
| W-03 | Low      | Buyer flow parsed the wrong source for the new RFQ id and did not surface attestation errors clearly.                                                                                      | Fixed  | Reads the id from `RfqCreated`; surfaces attest errors.                                                                            |
| W-04 | Low      | Failed balance decryption could be treated as zero; block time was read from the client clock.                                                                                             | Fixed  | A failed decrypt is never treated as zero; block timestamp used for deadlines.                                                     |
| W-05 | Low      | Overlapping busy states, wallet listeners left attached after disconnect, ACL table overflow, transparent header, missing no-winner copy, hero refusal panel not labelled as illustration. | Fixed  | Separate busy states; listeners detach; ACL table compacted to fit; opaque header; no-winner copy; panel labelled as illustration. |
| W-06 | Info     | Input bounds in the UI could drift from the contract.                                                                                                                                      | Fixed  | UI bounds match `MAX_WEIGHT`, `MAX_PRICE` and `MAX_DAYS`.                                                                          |

## Nym script findings

| ID   | Severity | Finding                                                                                                                                                               | Status | Fix                                                                                                                                                                                                                |
| ---- | -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| N-01 | High     | A retry could resend a raw transaction after broadcast, and a "nonce too low" response could be mistaken for success.                                                 | Fixed  | `withTxRetry` never retries after broadcast; `createResilientFetch` maps only duplicate raw-tx broadcasts to their own hash and never treats a bare "nonce too low" as success.                                    |
| N-02 | Medium   | Denial checks could count any error as `NOT_ENTITLED`; unresolved app-phase sockets were not counted as bypasses.                                                     | Fixed  | Denials count only on exact `NOT_ENTITLED`; the detector marks unresolved app-phase sockets as bypasses and handles pending sockets; offline bypass tests use a loopback server and exercise the real guard fetch. |
| N-03 | Medium   | Transport loaded `.env` after reading `SEPOLIA_RPC_URL`; redirects to non-allowlisted hosts were not rejected; configured RPC host was not allowlisted automatically. | Fixed  | Env loaded first; configured BSC RPC host allowlisted automatically; Request inputs preserved; redirects to non-allowlisted hosts rejected.                                                                        |
| N-04 | Low      | `warm-key.mjs`, `echo-ip.mjs` and `supervise.mjs` did not share the ready marker or guarded fetch; probe scripts could exit 0 on a bypass.                            | Fixed  | Scripts print `[nym] TUNNEL_READY` and use the guarded fetch; `supervise.mjs` buffers stdout for split markers; probes exit nonzero on bypasses.                                                                   |
| N-05 | Low      | `latency.mjs` could exit 0 with missing samples; key fetch did not validate through the guard.                                                                        | Fixed  | Nonzero exit on missing samples or errors; key fetch validates through the guard and retries the key URL.                                                                                                          |

## Docs and script findings

| ID   | Severity | Finding                                                                               | Status | Fix                                                                                                                                                           |
| ---- | -------- | ------------------------------------------------------------------------------------- | ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D-01 | Low      | Several docs carried pre-hardening numbers, old addresses, 6-bid wording and caveats. | Fixed  | README, PROOF, ROUTING, ARCHITECTURE, PRIVACY, THREAT_MODEL, SECURITY, LIMITATIONS and STATUS corrected; all live evidence is from the 2026-12-22 deployment. |
| D-02 | Low      | `.env.example`, default RPC and package metadata were inconsistent.                   | Fixed  | `.env.example` has no em dash and adds `SEPOLIA_RPC_URL`; Hardhat default RPC aligned to publicnode; package metadata and `artifact-size` script added.       |

## Pre-submission swarm audit (2026-12-27)

A second strict review ran before submission: contracts, web source and local build, live
production build, tooling, dependencies, and repo/git history secrets and docs.

### Contract review

No Critical or High finding in `SottoRFQ` or `SottoEscrow`. Checks passed for access control (no
owner backdoor or privileged mutator), escrow `onlyRfq` authorization, FHE input-proof and
zero-handle validation, least-privilege ACLs, encrypted range and score-overflow bounds, KMS
funding attestation, deadline boundaries, winner-index bounds, CEI ordering, replay protection,
settlement accounting, fixed-size loops and HCU limits. `npm test` passes 27 of 27.

| ID   | Severity             | Finding                                                                                                                                                                                                                                                                  | Status                                                                                                                                                                                                                                                                                                   |
| ---- | -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| S-01 | Medium (conditional) | Test-only `MockConfidentialUSD` has unrestricted `mint` and `exposeBalance`. It would be a serious flaw if used as the settlement asset.                                                                                                                                 | Accepted: it is never the live settlement asset. The live flow pins `cUSDCMock` and the deployment script asserts it; `MockConfidentialUSD` is a local test contract only.                                                                                                                               |
| S-02 | Low                  | A zero-budget RFQ passes funding (`0 == 0`), becomes `Funded`, can never accept an eligible bid (price must be `>= 1`), and resolves to `NO_WINNER`; it only wastes bidder gas.                                                                                          | Accepted and documented in [LIMITATIONS.md](LIMITATIONS.md). Contract source was left unchanged so it still compiles to the deployed bytecode.                                                                                                                                                           |
| S-03 | Low                  | Docs overstated three points: a zero-bid reclaim without KMS (it needs `Funded` first), the escrow winning-price ACL as settlement-only (it is persistent), and `winnerIdx` as the only public value in the system (the funding bit is also public).                     | Fixed in [LIMITATIONS.md](LIMITATIONS.md), [PRIVACY.md](PRIVACY.md), [ARCHITECTURE.md](ARCHITECTURE.md), [README.md](README.md), [MAINNET.md](MAINNET.md) and [SECURITY.md](SECURITY.md). Two NatSpec comments in the deployed source keep the old wording; source is untouched for bytecode provenance. |
| S-04 | Info                 | `FHECounter` is an unsafe demo template; `NaiveRFQ` is a deliberately leaky benchmark; out-of-range view indices revert with a panic; both-zero weights are valid and tie to the earliest bid; the winner path emits no `BuyerRefunded` (only the token transfer event). | Accepted and documented; none affects funds or the live auction flow.                                                                                                                                                                                                                                    |

### Web app, build and docs

| ID   | Severity | Finding                                                                                                                                                                                                                                                                                                                                                    | Status                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| ---- | -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| W-07 | High     | Public RPC proxies were not effectively resource-bounded: the rate-limit key trusted a spoofable `x-forwarded-for`, the bucket map could grow without a hard limit, the 32 KiB body check ran after buffering, upstream responses were unbounded, there were three attempts, and `eth_getLogs`, `eth_getProof`, `eth_getBlockReceipts` had no cost limits. | Fixed in `web/src/lib/rpcProxy.ts`: client key only from platform-written headers or `x-real-ip` when `TRUST_PROXY_HEADERS=1` (shared bucket otherwise), 5,000-entry bucket cap with oldest eviction, streaming body read cancelled above 32 KiB (plus declared length check), 1 MiB streaming response cap, two attempts with 15 s timeout, `eth_getProof` and `eth_getBlockReceipts` removed, `eth_getLogs` limited to hex ranges of at most 2,000 blocks. |
| W-08 | Medium   | Missing clickjacking, CSP, referrer and permissions headers; `X-Powered-By: Next.js` disclosed.                                                                                                                                                                                                                                                            | Fixed in `web/next.config.ts`: `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`, `Content-Security-Policy: frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'`, and `poweredByHeader: false`. HSTS is supplied by the platform.                                                                                                                                                 |
| W-09 | Low      | High `ws` advisory through `viem 2.55.19` (`ws 8.21.0`) in `web`.                                                                                                                                                                                                                                                                                          | Fixed: `web/package.json` overrides `ws` to `^8.23.0` (resolved 8.23.4) while keeping `viem 2.55.19`; `npm audit` in `web` reports 0 vulnerabilities.                                                                                                                                                                                                                                                                                                        |
| W-10 | Low      | Server and leftover dev source maps exist locally under `web/.next` (105 server `.map` files and stale `.next/dev`); `.next/static` has 0 maps.                                                                                                                                                                                                            | Local build artifacts only: git-ignored, not served to browsers, and not part of the repo. Production browser maps are absent.                                                                                                                                                                                                                                                                                                                               |
| W-11 | Info     | Docs described the 32 KiB cap as enforced before the code change, said "no backend state", and cited deployed CSS chunk `40aq0rmm1lcb0.css` which is absent from a fresh local build.                                                                                                                                                                      | Docs corrected alongside W-07/W-08; local rebuild emits content-equivalent chunk `22v1m43yoa_2z.css` (same `attr(data-label)` and `#070708` fix signatures); after the hardening redeploy the production alias still serves `40aq0rmm1lcb0.css` (43,413 B, same signatures), verified live in `evidence/audit-2026-12-27/prod-verify-after.txt`.                                                                                                             |

### Tooling, secrets and build

- **Lint:** `npm run lint` now passes. Prettier reformatted 40 files (docs, evidence JSON, tests,
  config); ESLint was already clean.
- **Tests and builds:** `npm test` 27 passing; `npm run build:ts`, `npm --prefix web run typecheck`
  and `npm --prefix web run build` clean.
- **Dependencies:** `web` reports 0 vulnerabilities. The root Hardhat toolchain still reports one
  high `zod <4.6.6` advisory (GHSA-mrhx-c7xc-m3w5) via `abitype`; the latest Hardhat (3.25.0)
  requires `zod ^3.23.8`, and no fixed 3.x release exists, so `npm audit fix --force` would
  downgrade Hardhat to 2.30.0 and break the toolchain. Accepted as a dev-only risk: the web app has
  its own lockfile (`zod 4.6.7`) and never loads the root `zod`; the root package is local CLI
  tooling, not deployed.
- **Secrets:** exact-value scans for `BSC_TESTNET_PRIVATE_KEY` and `VERCEL_OIDC_TOKEN` found 0 hits
  in `web/src`, `web/.next`, tracked files, `web/.vercel` and all 792 objects reachable in git
  history (0 dangling blobs). Only public RPC defaults, public addresses and public evidence values
  appear. `.env` and `web/.env.local` remain ignored and untracked.
- **On-chain bytecode:** runtime bytecode at both live addresses matches the compiled artifacts
  after masking immutable slots (17,714 B and 7,062 B; 0 differences outside immutables).
- **Hardening checks, local:** 21 of 21 local checks passed against `next start`: headers, absent
  `X-Powered-By`, method allowlist, `eth_getLogs` range rejection, batch rejection, declared and
  chunked bodies over 32 KiB returning 413, spoofed forwarding headers not creating buckets, and a
  platform-scoped bucket honoured (`evidence/audit-2026-12-27/local-hardening-check.txt`).
- **Hardening checks, live production:** deployment `dpl_5nZwxdmCwxytu2gyY28Pfhkz5Dsm` (READY,
  alias https://sotto-eight-iota.vercel.app) was verified with 18 of 18 summary checks passing
  (`evidence/audit-2026-12-27/prod-verify-after.txt`, details in
  `evidence/audit-2026-12-27/README.md`): new headers and absent `X-Powered-By` on all seven
  pages, 20 of 20 referenced chunks loading, no secrets or source maps in served assets, and the
  proxy limits enforced on `/api/rpc` and `/api/sepolia`. One limit: Vercel's Attack Challenge
  Mode had briefly challenged the earlier rapid probe of the pre-hardening deployment; the
  challenge had cleared before this run and no challenge responses appear in it.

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
