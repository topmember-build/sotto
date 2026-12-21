# Sotto: status (Phases 0 to 3)

_Last updated: 2026-12-21 (Phase 3 Nym mixnet transport built and proven; GATE D passed over the mixnet)_

**Gate A: PASSED. Gate B: PASSED (mock 10.70M HCU + live 6-bid `close()`). Token spike: PASSED. SottoEscrow + KMS-attested proof of funds: PASSED live. Funded auctions (#0 3 bids, #1 6 bids): PASSED live. Web app: BUILT + DEPLOYED live at https://sotto-eight-iota.vercel.app (observer + detail pages render the live RFQs with zero console errors). Nym mixnet reference client: BUILT, 0-bypass detector proven, IP diff, cold FHE key/CRS fetch, 3-flow latency table, and GATE D (complete funded RFQ #3 over the mixnet, 229 mixnet calls, 13/13 checks, 0 bypasses) PASSED live.**

## Phase 3: Nym mixnet transport (`scripts/nym/`, `ROUTING.md`, evidence in `evidence/nym/`)

- **What it is:** a Node reference client in which every application-phase request goes over the Nym mixnet. `transport.mjs` arms a socket-level bypass detector, brings the smolmix tunnel up, then replaces `globalThis.fetch` with a fail-closed wrapper: allowlisted HTTPS hosts go to `mixFetch`, `data:` URLs go to the real fetch (SDK probe, no network), everything else throws `ClearnetBlockedError` before I/O. `app.transport(url)` is viem `http(url, { fetchFn: resilient, timeout: 150_000, retryCount: 0 })`. Allowlisted hosts (4): BSC testnet RPC (`BSC_TESTNET_RPC_URL`, default publicnode), Sepolia RPC (`SEPOLIA_RPC_URL`, default `sepolia.drpc.org`, for the FHE SDK's `KMSGeneration` key verification), `relayer.testnet.zama.org`, and the Zama key/CRS S3 bucket.
- **Bypass detector:** `bypass-detector.mjs` subscribes to `node:diagnostics_channel` `net.client.socket` before tunnel setup; setup endpoints are recorded, and any app-phase direct socket to anything else is a bypass. Tests: `bypass.test.mjs` 5/5 (including a planted direct RPC leak), `fhe-key.test.mjs` 2/2 (offline), `mixnet.test.mjs` 1/1 (live tunnel smoke test, 0 bypasses).
- **Evidence files:**
  - `ip-diff.txt`, `echo-ip.log`: direct IP `102.91.4.240`, mixnet exit `89.36.161.169`, changed YES.
  - `fhe-key-cold.log`: cold FHE key and CRS over the mixnet. Key URL 12.5 s, public key 33,018 B at +26.8 s, CRS 4,571,368 B in 70 ranged 64 KiB chunks at 911.6 s (4.9 KiB/s), whole run 956.9 s (about 16 minutes). Cached at `.cache/nym/fhe-key-97.{json,pub,crs}` (gitignored; verified against KMS on every use).
  - `latency.json` + `latency.md`: 5 runs per cell, 3 flows, 0 bypasses, 38 mixnet calls, tunnel setup 9.6 s, RPC `https://data-seed-prebsc-1-s1.bnbchain.org:8545`. Medians (direct -> mixnet): `rpc-read` 244 -> 1,075 ms, `relayer-decrypt` 2,781 -> 4,593 ms, `tx-submit` 1,289 -> 6,142 ms. Full samples in `ROUTING.md` section 5.
  - `encrypt` over the mixnet (documented separately because it needed a different Sepolia endpoint): with `ethereum-sepolia-rpc.publicnode.com` the SDK's 10 s key-check POSTs aborted at 10 s (4/4) and encrypt failed in 41.2 s (`encrypt-probe.log`). With `sepolia.drpc.org` the 13 `KMSGeneration` POSTs answered in 0.8 to 2.1 s and encrypt passed in 57.3 s with 0 bypasses (`encrypt-probe-drpc.log`). `sepolia.drpc.org` is now the default Sepolia host.
  - `decrypt-blocked-probe.log`: one allowed and one denied user decryption of RFQ #3's winning price over the mixnet (buyer reads 900, owner gets `NOT_ENTITLED`), 14 mixnet calls, 0 bypasses, 0 refused non-allowlisted requests.
  - `e2e-rfq.json` + `e2e-rfq.log`: **GATE D PASS**. Complete funded RFQ #3 over the mixnet: tunnel setup 15.2 s (first attempt), 229 mixnet fetch calls, 13/13 checks `[ok]`, detector CLEAN (0 bypasses, 0 app sockets, 6 sockets observed, setup endpoints `185.100.84.193:9001`, `92.39.63.14:443`), 471.8 s total including the 210 s deadline wait (261.8 s active). Txs: `createRfq` `0x860ae028...4af8` (gas 1,145,962), `attestFunding` `0xd6cff46e...8b29` (398,463), bids A `0x8e97ede2...c522`, B `0x4b357b21...6948`, C `0x652231e8...3899`, `close` `0xc128d4b8...f2f3` (919,867), `finalizeReveal` `0xb8826772...2592` (1,216,724). Winner index 2 (seller C, score 55,200; price 900). Buyer 4,000 -> 3,100 cUSDCMock, winner 80,000 -> 80,900, losing seller A balance handle `0x0`; ACL allows buyer and winner only; 6 live relayer denials all `NOT_ENTITLED`. Four parallel `sdk.encrypt` calls took 80.5 s.
- **Robustness built while running GATE D:**
  - `supervise.mjs`: spawns a script in a fresh process and retries only when `[nym] TUNNEL_READY` never prints (public tunnel setup is flaky, roughly one attempt in two fails on entry gateway/IPR connect; the smolmix WASM cannot be re-initialised in-process).
  - `createResilientFetch` in `transport.mjs`: each mixnet attempt is bounded at 40 s and retried up to 3 times through `mixFetch` to the same host; duplicate raw-tx broadcasts ("already known" / "nonce too low") map to `keccak256(rawTx)`; a caller's own abort signal is never overridden. Added after the first GATE D attempt (RFQ #2, `createRfq` `0x56e72458...0781`) attested funding on chain and then died after 2 minutes inside one unanswered viem request. RFQ #2 remains on chain funded, deadline passed, 0 bids, reclaimable by its buyer. The passing GATE D run needed 0 retries (229 calls, 1 SDK-side Sepolia key-check abort that it recovered from).
  - `encryptWithRetry` in `rfq-e2e.mjs`: encrypt is read-only client work, so a failed round trip is retried up to 3 times.
- **Recorded runs RPC:** `BSC_TESTNET_RPC_URL=https://data-seed-prebsc-1-s1.bnbchain.org:8545` (publicnode's testnet txpool was full on Dec 21 and its HTTP fetch was intermittently flaky). Default remains `https://bsc-testnet-rpc.publicnode.com`; the configured host is allowlisted automatically.
- **Hosted web app limit:** the Vercel browser showcase reads chain state through same-origin `/api/rpc`, which is a clearnet passthrough, not the mixnet. The Node reference client is the tested mixnet path. This is stated in `ROUTING.md` and `LIMITATIONS.md`.
- **Nym-track reporting:** `ROUTING.md` (transport rule, 15-row flow inventory, bypass evidence, IP diff, latency, cold key fetch, GATE D, BNB stack section, reproduce, limits), `PROOF.md`, `ARCHITECTURE.md`, `THREAT_MODEL.md`, `PRIVACY.md`, `SECURITY.md`, `LIMITATIONS.md`, `README.md`.

## Phase 2: web app (`sotto-spike/web/`, commit `d4a5fea`)

- **Live app:** https://sotto-eight-iota.vercel.app (Vercel project `topmember-builds-projects/sotto`; Next.js 16.5.3 + React 19.3.1 + viem 2.55.19 + `@zama-fhe/sdk@3.9.2`). COOP `same-origin` + COEP `require-corp` headers verified on the deployment. No database, no accounts, no custodian: static pages + `/api/rpc` (stateless JSON-RPC passthrough with 3 retries; upstream `NEXT_PUBLIC_RPC_URL` / `RPC_URL`, default `https://bsc-testnet-rpc.publicnode.com`).
- **Routes:** `/` landing (three roles, live RFQs, "who learns what" matrix, how a deal runs) · `/buyer` console (mint USDCMock → SDK `shield` → decrypt confidential balance → `setOperator(escrow)` → encrypted budget + weights + window → `createRfq` → KMS public-decrypt of the funding bit → `attestFunding` → redirect to detail; lists own RFQs) · `/seller` console (funded RFQs grouped: open for bids / deadline reached / settled / closed without a sale) · `/observer` public ledger (no wallet; counts, state, sealed budget handles, public funding bit, outcome) · `/rfq/[id]` full record (phase banner, sealed bids with ciphertext handles, escrow card incl. budget↔deposit handle identity, "your private view" decrypt-own via `sdk.decryption.decryptValues`, role-aware actions: attest / close / reveal / reclaimEmpty / bid form, "try to decrypt it anyway" surfacing relayer `NOT_ENTITLED`, live on-chain ACL truth table, "what the public learns").
- **ACL truth table verified on the deployed app (RFQ #1, read live via `isBudgetReadable`/`isPriceReadable`):** owner denied on budget + all 6 bids; buyer allowed budget + winning bid #2 only; winning seller allowed own bid #2 only; losing seller A allowed own bid #0 only; stranger denied everything.
- **Verification done:** `tsc --noEmit` clean (root + web), `next build` clean (Routes: `/api/rpc` ƒ, `/buyer` ○, `/observer` ○, `/rfq/[id]` ƒ, `/seller` ○), ESLint clean on the Hardhat code, 23/23 tests still passing. Browser (in-app Chromium, deployed URL): `/`, `/observer`, `/rfq/1` render live chain data with **zero console errors**.
- **Not verified by an agent (needs a human wallet):** the wallet-connected click paths (mint/shield/create/bid/close/reveal/private-view decrypt), the in-app browser has no EIP-1193 wallet and no direct relayer egress. The same SDK calls they wrap are the ones exercised live by `scripts/sotto-testnet.mjs`. GATE C (stranger completes buyer → 3 bids → close → decrypt in <90 s) is still open.
- **Details:** `web/README.md`; ABI generated by `scripts/export-web-abi.mjs` (`npm run abi:web`); root scripts `web:dev` / `web:build` / `web:start` / `web:typecheck`; `web/` excluded from root `tsconfig.json`, ESLint, Prettier.

## Live evidence: Phase 1 (BSC testnet, chain 97, all txs `status=success`)

**SottoRFQ(cUSDCMock) deployed at `0x11168c4ba99335c0759b386f334cd4cbf471b48f`** (tx `0xd342e717…56c2`, gas 5,431,085, the escrow creation code is embedded).
**SottoEscrow (created in the constructor) at `0xcc71Dc20D89C3f6b2F514B57CE0F53b233b55730`** · settlement asset **cUSDCMock `0xbD875FBC6048461f703691793049Da082CeF9e78`**.

### RFQ #0: funded auction with 3 bids (`node scripts/sotto-testnet.mjs`)

| Step | Tx | Gas / result |
|---|---|---|
| Buyer `USDCMock.mint(buyer, 45,000e6)` | `0xaf3ea6a2…098e` | 52,587 |
| Buyer shield 45,000 USDCMock → cUSDCMock (SDK `wrapped.shield`) | `0x66224d92…725a` | 10.2 s |
| Buyer `cUSDCMock.setOperator(escrow, uint48.max)` | `0x932b3080…44c3` | 51,234: `isOperator(buyer, escrow) == true` |
| Buyer `createRfq` (enc. budget 45,000e6, weights 60/40) | `0x370a0a80…b0d7` | 1,188,499: budget pulled into escrow; **RFQ budget handle == escrow amount handle** `0x87fb5a02…610500` |
| KMS public-decrypt of the **funding bit** (`ebool`) | (3.3 s) | **`true` → FUNDED** |
| Owner (permissionless) `attestFunding()`: `checkSignatures` on-chain | `0x40309dca…6826` | 398,415: `RfqFunded`, RFQ `funding=1`, escrow deposit `state=2 (Funded)` |
| Seller A `submitBid` (42,000 · 20 d) | `0x05206fb2…fbed` | 479,304 |
| Seller B `submitBid` (44,000 · 5 d) | `0x3bdd3a18…c8c3` | 464,726 |
| Seller C `submitBid` (40,000 · 30 d) | `0xf102db98…bc01` | 467,248 |
| Owner `close()`: FHE scoring + budget gate + argmin | `0x07f43d5d…3c5a` | 919,855 |
| KMS public-decrypt of the **winner index** only | (13.4 s) | **index 2** |
| Owner `finalizeReveal()`: proof verified, **atomic settlement in escrow** | `0x88565372…5ced` | 1,242,089: `RfqRevealed(winner=C, idx 2)` + escrow `WinnerPaid(winner=C)`; deposit `state=4 (Settled)` |

**Settlement verified under encryption (live):** buyer confidential balance after = **5,000** (45,000 − 45,000 escrowed + 5,000 change) · winner C balance = **40,000** · losing seller A balance handle = `0x0` (never paid).

### RFQ #1: 6 bids, the contract maximum (same SottoRFQ + escrow, `--sellers 6`)

| Step | Tx | Gas / result |
|---|---|---|
| Buyer mint 40,000 USDCMock → shield (5,000 → 45,000 cUSDCMock) | `0x4f631728…ce78` / `0x9f07dfa2…6408` | 52,587 / 11.5 s |
| Buyer `setOperator(escrow, uint48.max)` | `0x3cede687…a542` | 31,334 |
| Buyer `createRfq` | `0xcf35bd47…65a5` | 1,145,998: budget handle == escrow amount handle `0x3f6df9b9…610500` |
| KMS public-decrypt funding bit | (4.9 s) | **`true` → FUNDED** |
| Owner `attestFunding()` | `0x6b3a6f9c…170f` | 398,427: `RfqFunded` |
| Bids A-F (A 42k/20d · B 44k/5d · C 40k/30d · D 46k/1d · E 41k/35d · F 43k/10d) | `0x48ece4e0…68d2`, `0x064b90f8…504d`, `0xed83cf67…813f`, `0xfb744d1f…a810`, `0x1493f97b…b0e6`, `0x99578d8d…863f` | 464,738 - 479,304 each |
| Owner `close()`: **first live 6-bid close**, accepted under the 20M HCU limit | `0x82dc3f85…f4a` | **1,601,104** |
| KMS public-decrypt winner index | (14.1 s) | **index 2** (C: 2,401,200 beats E 2,461,400 · A 2,520,800 · F 2,580,400 · B 2,640,200; D 46,000 > budget 45,000 excluded by the encrypted gate) |
| Owner `finalizeReveal()` + escrow settlement | `0x934d1557…c449` | 1,216,676: `RfqRevealed(C, 2)` + `WinnerPaid(C)`; deposit `state=4 (Settled)` |

**Settlement verified under encryption (live):** buyer 45,000 → **5,000** (−45,000 escrowed + 5,000 change) · seller C 40,000 → **80,000** (received **+40,000**) · losing seller A balance handle `0x0`.

> Note: the first 6-bid invocation lost its RPC connection (`getBlock` fetch failure) during the deadline wait after all 6 bids landed. The script now retries RPC hiccups and supports `--resume <id>` (with explicit pre-auction balances + `--reveal-tx` to re-read events from the settlement receipt). RFQ #1 was closed and settled via that path; every verdict check passed.

### Blindness on the live chain (RFQ #0 and RFQ #1, ACL view + real relayer user-decrypt)

| Check | RFQ #0 | RFQ #1 |
|---|---|---|
| Winning amount readable by buyer | ALLOW: **40,000** | ALLOW: **40,000** |
| Winning amount readable by winning seller | ALLOW: **40,000** | ALLOW: **40,000** |
| Winning amount readable by escrow (the payer) | - | ALLOW (ACL only; escrow is a contract, it never decrypts) |
| Winning amount readable by owner | **DENY: `NOT_ENTITLED`** | **DENY: `NOT_ENTITLED`** |
| Winning amount readable by losing seller A | **DENY: `NOT_ENTITLED`** | **DENY: `NOT_ENTITLED`** |
| Losing bid (idx 0) readable by buyer | **DENY: `NOT_ENTITLED`** | **DENY: `NOT_ENTITLED`** |
| Losing bid (idx 0) readable by owner | **DENY: `NOT_ENTITLED`** | **DENY: `NOT_ENTITLED`** |
| Losing bid (idx 0) readable by winning seller C | **DENY: `NOT_ENTITLED`** | **DENY: `NOT_ENTITLED`** |
| Budget readable by owner | - | **DENY: `NOT_ENTITLED`** (ACL view `false`) |

**What was publicly decrypted across the whole system, live:** the funding bit (1 bit per RFQ) and the winner index. Nothing else, ever.

## Contract design (Phase 1, committed `1465c08`)

- `SottoEscrow.sol` (inherits `ZamaMultiChainConfig`, created by `SottoRFQ`'s constructor; `token` + `rfq` immutable; only the RFQ may call mutators):
  - `deposit(rfqId, buyer, amount)`: lends the token transient ACL, calls `cUSDCMock.confidentialTransferFrom(buyer, escrow, amount)` (buyer must have set the escrow as ERC-7984 operator), computes `ok = FHE.eq(transferred, amount)` (ERC-7984 safe-math moves the full amount or 0, never partial), persists + `makePubliclyDecryptable(ok)`, stores `Deposit{buyer, amount, fundingOk, state=Pending}`.
  - `markFunding(rfqId, ok)` (called by RFQ after KMS verification), `settle(rfqId, winner, winningPrice)` (pay winner, `change = FHE.sub(amount, price)`, pay buyer the change, the auction's budget gate guarantees no underflow), `refund(rfqId)` (full budget on NO_WINNER or empty RFQ). Views: `getDeposit`, `fundingHandle`.
- `SottoRFQ.sol` (constructor `SottoRFQ(IConfidentialERC20 token_)`):
  - `createRfq`: persists inputs, `FHE.allow(budget, escrow)`, `escrow.deposit(...)`: the escrow holds **the same ciphertext** the auction compares bids against.
  - `attestFunding(id, handles, cleartexts, proof)`: **permissionless**; checks handle == `escrow.fundingHandle(id)`, `FHE.checkSignatures`, decodes `bool`; `true → Funded + RfqFunded`, `false → Unfunded + RfqUnfunded` (proof-of-funds with no amount revealed; an underfunded buyer's RFQ is dead and never touches other RFQs' escrow funds). Non-replayable.
  - `submitBid` / `close` require `funding == Funded` (`RfqNotFunded`).
  - `reclaimEmpty(id)`: buyer-only, after deadline, only if `Funded && bidCount == 0 && !closed` → `escrow.refund(id)`, marks NO_WINNER.
  - `finalizeReveal`: NO_WINNER → `escrow.refund(id)`; winner → `FHE.allow(winning.price, escrow)` then `escrow.settle(...)` atomically in the same tx. ACL to buyer + winning seller unchanged (owner still denied).
  - `RfqView` adds `funding` + `fundingOkHandle`.
- `contracts/mocks/MockConfidentialUSD.sol`: test-only ERC-7984 mock mirroring OZ `@openzeppelin/confidential-contracts@0.5.3` semantics (safe-math `_update`, operators, `confidentialTransfer`/`From`) + open `mint` faucet + test-only `exposeBalance(holder, observer)`.
- Bytecode size: `SottoRFQ` runtime **16,793 B** (EIP-170 limit 24,576), `SottoEscrow` 7,062 B (`node scripts/artifact-size.mjs`).

## Local tests: 23 passing (`npm test`)

- `FHECounter`: 3 tests.
- `SottoRFQ`: 11 tests (adapted to funded RFQs: mock token + operator + attestation in `createRfq` helper).
- `SottoEscrow`: **9 tests**: budget ciphertext identity + escrow balance + outsider-balance decryption denial; operator-approval required (missing or expired → revert); permissionless attestation opens bidding + cannot replay; **underfunded buyer → proven Unfunded, no bids/close/reclaim, other buyer's escrow funds untouched**; forged cleartext + wrong handle rejected; **atomic settlement** (winner +40,000, buyer 60,000 from 100,000, escrow 0, `WinnerPaid`, deposit Settled, balances readable only by holders, blindness intact, one-shot reveal, direct escrow calls from non-RFQ rejected); NO_WINNER full refund; zero-bid `reclaimEmpty` (buyer-only, after deadline, one-shot); reclaim refused when bids exist.
- **HCU (mock):** `close()` with 6 bids = **10,704,256 HCU**, depth **2,114,000** · `finalizeReveal` + escrow settlement = **1,334,096 HCU**, depth **586,000** (limits 20,000,000 / 5,000,000). Live 6-bid `close()` succeeded (1,601,104 gas).

## Scripts

| Script | What it does | Status |
|---|---|---|
| `scripts/spike.mjs` | Gate A: FHECounter encrypt → increment → decrypt | ✅ passed live |
| `scripts/token-spike.mjs` | USDCMock mint → shield → cUSDCMock transfer → decrypt checks | ✅ passed live |
| `scripts/sotto-testnet.mjs` | Full funded auction: mint → shield → `setOperator` → `createRfq` → public-decrypt funding bit → `attestFunding` → N bids → `close` → public-decrypt winner index → `finalizeReveal` (atomic escrow settlement) → balance + ACL + live-decryption-denial checks. Flags: `--sellers 3..6`, `--reuse <addr>`, `--resume <id> [--reveal-tx <hash>] [--buyer-before N] [--winner-before N]` | ✅ passed live (3 bids, 6 bids) |
| `scripts/artifact-size.mjs` | Runtime/creation bytecode sizes vs EIP-170 | ✅ |
| `scripts/balance.mjs`, `scripts/read-count.mjs`, `scripts/probe-tokens.mjs`, `scripts/probe-wrapper.mjs` | Wallet balance, FHECounter read, token probe, ERC-1967 implementation probe | ✅ |

All live scripts call `process.exit(0)` at the end, the SDK leaves a keep-alive handle open, so Node otherwise hangs on success.

Phase 3 scripts (`scripts/nym/`): `transport.mjs` (fail-closed mixnet fetch + resilient retries + viem transport), `bypass-detector.mjs`, `bypass.test.mjs`, `fhe-key.mjs` (ranged fetch + disk cache), `fhe-key.test.mjs`, `mixnet.test.mjs`, `echo-ip.mjs`, `warm-key.mjs`, `latency.mjs`, `rfq-e2e.mjs` (GATE D), `supervise.mjs`, `encrypt-probe.mjs`, `decrypt-blocked-probe.mjs` (diagnostic: one allowed and one denied user decryption over the mixnet, 0 bypasses, 0 refused requests), `inspect-rfq.mjs` (read-only chain inspector, direct RPC), plus early probes (`probe-*.mjs`, `diag-tx.mjs`, `debug-mixnet.mjs`, `health.mjs`). See `ROUTING.md` section 9 for the reproduce commands.

## Gotchas found (live + tests)

- Official RPC `https://bsc-testnet.bnbchain.org` was unreliable/rate-limited on 2026-12-20 (returned 0 balance / HTTP failure). **Use `https://bsc-testnet-rpc.publicnode.com`** (set in `.env`, `.env.example`, scripts). Even publicnode occasionally drops a request → the live script retries `getBlock`.
- `publicnode` rejects wide `eth_getLogs` block ranges (`Invalid parameters`) → re-read events from a known tx receipt instead (resume path `--reveal-tx`).
- `decryptValues` returns **`number`** for small euint values, not `bigint`: cast with `BigInt()`.
- `sdk.decryption.decryptPublicValues` on an `ebool` returns `true`/`false` (normalize before use).
- The FHEVM mock user-decrypt helper signs with a wallet client, so it cannot decrypt **as a contract address** (e.g. the escrow's own balance). Tests use the mock token's test-only `exposeBalance(holder, observer)` to lend ACL to an observer wallet; the real cUSDCMock has no such function.
- FHE contracts that call FHE ops must inherit `ZamaMultiChainConfig` (otherwise `FHE.asEuint64`/`allowTransient` hit the zero-address ACL in tests and on-chain).
- ERC-7984 transfers require the token contract to hold ACL on the amount ciphertext → `FHE.allowTransient(amount, address(token))` before `confidentialTransfer` / `confidentialTransferFrom`.
- `USDCMock.mint(address,uint256)` is public; the escrow consumes cUSDCMock via `confidentialTransferFrom`, so the buyer sets the escrow as operator (`setOperator(escrow, uint48.max)`).
- Hardhat 3 does not auto-load `.env`: the config has a small loader.
- Solidity: an `error` and an `event` cannot share a name (`FundingResolved`).

## Wallets (testnet throwaways, gitignored state files)

- Owner/deployer: `0x65D3c0ceB69eC5Df8a39D053CF703148c39cF227`: **0.00096 tBNB left** after GATE D (nonce 82; top up before another live run).
- Buyer: `0xe31D258140673614EC0195b1F2d20EB12EDE2b2A` (4,000 cUSDCMock before GATE D; paid 900 in RFQ #3, now **3,100 cUSDCMock**; RFQ #2 holds 1,000 more in escrow, reclaimable with `reclaimEmpty(2)`).
- Sellers A-F: `0xCBc3…06e4`, `0xE599…F12f`, `0x92EE01D6…4108` (C, the winner, holds **80,900 cUSDCMock** after GATE D), `0xa629…eDf7`, `0xf317…17E9`, `0xF23E…7572`.
- State files: `.sotto-address` (now `0x11168c4b…b48f`), `.sotto-wallets.json` (buyer + 6 seller keys), `.spike-address`.

## Phase 0 evidence (kept for the record: old contract `0x99ff…8dac`)

- Gate A: `FHECounter` `0x7838b5cfc634520a6e1ad69dc39304acdf719bf2`; `increment` tx `0xb6a513ea…4420` (gas 327,043); count 1 → 2 via `sdk.decryptValues` (~3.4 s; first encrypt 19-34 s).
- Token spike: USDCMock mint `0xf43e…655c` → shield 1,000 cUSDCMock `0x1e12…8730` → `confidentialTransfer` 250 `0x473e…3a4` → 750 / 250; third-party decrypt denied `NOT_ENTITLED`.
- Phase 0 auction (unfunded, no escrow): RFQ #1 on `0x99ff…8dac`: `createRfq` `0x48cd…0681`, 3 bids, `close()` `0xf813…d90c` (gas 919,600), winner index 2, `finalizeReveal` `0x2c81…3cb5` (gas 449,873) → seller C; blindness denials as above.

## Next actions

1. **Phase 3, Nym network layer: DONE and committed** (`68cdf40`, working tree clean). **Public repo pushed:** https://github.com/topmember-build/sotto (`origin` = this repo, `main` tracks `origin/main`; the Zama template is kept as remote `upstream`; repo is public with homepage set to the live app and topics bnb-chain, zama, fhevm, nym, mixnet, privacy, sealed-bid-auction; the repo was a shallow clone, unshallowed from `upstream` before the first push; `.env`, `.sotto-wallets.json` and `.cache` are confirmed absent on GitHub). Optional cleanup: reclaim RFQ #2 with the buyer (`reclaimEmpty(2)`).
2. **Submission tracks: Zama + Nym.** One project entering two partner tracks was confirmed allowed by the organisers in the BNB Hack Telegram (Dec 21, 2026); the Zama-only fallback is retired.
3. Submission assets: video (3:00), X thread (6 posts), fill `<repo>/<video>/<x>` in `05-submission-assets.md`; `PROOF.md` and `README.md` are written.
4. Human actions: Zama office hours Dec 22 10:00 UTC (`luma.com/zama-bnb-workshop`); GATE C walkthrough on https://sotto-eight-iota.vercel.app with MetaMask (BSC testnet + faucet tBNB).
5. Top up owner tBNB before any further live deployment or live run.
6. Optional after Phase 3: Phase 5 `sotto-agent` + ERC-8004 adapter; Privacy Pools mainnet stretch (cut if it fails).
