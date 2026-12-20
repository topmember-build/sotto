# Sotto — Phase 1 status

_Last updated: 2026-12-20 (after live funded auctions on BSC testnet: 3 bids + 6 bids max)_

**Gate A: PASSED. Gate B: PASSED (mock 10.70M HCU + live 6-bid `close()`). Token spike: PASSED. SottoEscrow + KMS-attested proof of funds: PASSED live. Funded auctions (#0 3 bids, #1 6 bids): PASSED live.**

## Live evidence — Phase 1 (BSC testnet, chain 97 — all txs `status=success`)

**SottoRFQ(cUSDCMock) deployed at `0x11168c4ba99335c0759b386f334cd4cbf471b48f`** (tx `0xd342e717…56c2`, gas 5,431,085 — the escrow creation code is embedded).
**SottoEscrow (created in the constructor) at `0xcc71Dc20D89C3f6b2F514B57CE0F53b233b55730`** · settlement asset **cUSDCMock `0xbD875FBC6048461f703691793049Da082CeF9e78`**.

### RFQ #0 — funded auction with 3 bids (`node scripts/sotto-testnet.mjs`)

| Step | Tx | Gas / result |
|---|---|---|
| Buyer `USDCMock.mint(buyer, 45,000e6)` | `0xaf3ea6a2…098e` | 52,587 |
| Buyer shield 45,000 USDCMock → cUSDCMock (SDK `wrapped.shield`) | `0x66224d92…725a` | 10.2 s |
| Buyer `cUSDCMock.setOperator(escrow, uint48.max)` | `0x932b3080…44c3` | 51,234 — `isOperator(buyer, escrow) == true` |
| Buyer `createRfq` (enc. budget 45,000e6, weights 60/40) | `0x370a0a80…b0d7` | 1,188,499 — budget pulled into escrow; **RFQ budget handle == escrow amount handle** `0x87fb5a02…610500` |
| KMS public-decrypt of the **funding bit** (`ebool`) | — (3.3 s) | **`true` → FUNDED** |
| Owner (permissionless) `attestFunding()` — `checkSignatures` on-chain | `0x40309dca…6826` | 398,415 — `RfqFunded`, RFQ `funding=1`, escrow deposit `state=2 (Funded)` |
| Seller A `submitBid` (42,000 · 20 d) | `0x05206fb2…fbed` | 479,304 |
| Seller B `submitBid` (44,000 · 5 d) | `0x3bdd3a18…c8c3` | 464,726 |
| Seller C `submitBid` (40,000 · 30 d) | `0xf102db98…bc01` | 467,248 |
| Owner `close()` — FHE scoring + budget gate + argmin | `0x07f43d5d…3c5a` | 919,855 |
| KMS public-decrypt of the **winner index** only | — (13.4 s) | **index 2** |
| Owner `finalizeReveal()` — proof verified, **atomic settlement in escrow** | `0x88565372…5ced` | 1,242,089 — `RfqRevealed(winner=C, idx 2)` + escrow `WinnerPaid(winner=C)`; deposit `state=4 (Settled)` |

**Settlement verified under encryption (live):** buyer confidential balance after = **5,000** (45,000 − 45,000 escrowed + 5,000 change) · winner C balance = **40,000** · losing seller A balance handle = `0x0` (never paid).

### RFQ #1 — 6 bids, the contract maximum (same SottoRFQ + escrow, `--sellers 6`)

| Step | Tx | Gas / result |
|---|---|---|
| Buyer mint 40,000 USDCMock → shield (5,000 → 45,000 cUSDCMock) | `0x4f631728…ce78` / `0x9f07dfa2…6408` | 52,587 / 11.5 s |
| Buyer `setOperator(escrow, uint48.max)` | `0x3cede687…a542` | 31,334 |
| Buyer `createRfq` | `0xcf35bd47…65a5` | 1,145,998 — budget handle == escrow amount handle `0x3f6df9b9…610500` |
| KMS public-decrypt funding bit | — (4.9 s) | **`true` → FUNDED** |
| Owner `attestFunding()` | `0x6b3a6f9c…170f` | 398,427 — `RfqFunded` |
| Bids A–F (A 42k/20d · B 44k/5d · C 40k/30d · D 46k/1d · E 41k/35d · F 43k/10d) | `0x48ece4e0…68d2`, `0x064b90f8…504d`, `0xed83cf67…813f`, `0xfb744d1f…a810`, `0x1493f97b…b0e6`, `0x99578d8d…863f` | 464,738 – 479,304 each |
| Owner `close()` — **first live 6-bid close**, accepted under the 20M HCU limit | `0x82dc3f85…f4a` | **1,601,104** |
| KMS public-decrypt winner index | — (14.1 s) | **index 2** (C: 2,401,200 beats E 2,461,400 · A 2,520,800 · F 2,580,400 · B 2,640,200; D 46,000 > budget 45,000 excluded by the encrypted gate) |
| Owner `finalizeReveal()` + escrow settlement | `0x934d1557…c449` | 1,216,676 — `RfqRevealed(C, 2)` + `WinnerPaid(C)`; deposit `state=4 (Settled)` |

**Settlement verified under encryption (live):** buyer 45,000 → **5,000** (−45,000 escrowed + 5,000 change) · seller C 40,000 → **80,000** (received **+40,000**) · losing seller A balance handle `0x0`.

> Note: the first 6-bid invocation lost its RPC connection (`getBlock` fetch failure) during the deadline wait after all 6 bids landed. The script now retries RPC hiccups and supports `--resume <id>` (with explicit pre-auction balances + `--reveal-tx` to re-read events from the settlement receipt). RFQ #1 was closed and settled via that path; every verdict check passed.

### Blindness on the live chain (RFQ #0 and RFQ #1, ACL view + real relayer user-decrypt)

| Check | RFQ #0 | RFQ #1 |
|---|---|---|
| Winning amount readable by buyer | ALLOW — **40,000** | ALLOW — **40,000** |
| Winning amount readable by winning seller | ALLOW — **40,000** | ALLOW — **40,000** |
| Winning amount readable by escrow (the payer) | — | ALLOW (ACL only; escrow is a contract, it never decrypts) |
| Winning amount readable by owner | **DENY — `NOT_ENTITLED`** | **DENY — `NOT_ENTITLED`** |
| Winning amount readable by losing seller A | **DENY — `NOT_ENTITLED`** | **DENY — `NOT_ENTITLED`** |
| Losing bid (idx 0) readable by buyer | **DENY — `NOT_ENTITLED`** | **DENY — `NOT_ENTITLED`** |
| Losing bid (idx 0) readable by owner | **DENY — `NOT_ENTITLED`** | **DENY — `NOT_ENTITLED`** |
| Losing bid (idx 0) readable by winning seller C | **DENY — `NOT_ENTITLED`** | **DENY — `NOT_ENTITLED`** |
| Budget readable by owner | — | **DENY — `NOT_ENTITLED`** (ACL view `false`) |

**What was publicly decrypted across the whole system, live:** the funding bit (1 bit per RFQ) and the winner index. Nothing else — ever.

## Contract design (Phase 1, committed `1465c08`)

- `SottoEscrow.sol` (inherits `ZamaMultiChainConfig`, created by `SottoRFQ`'s constructor; `token` + `rfq` immutable; only the RFQ may call mutators):
  - `deposit(rfqId, buyer, amount)`: lends the token transient ACL, calls `cUSDCMock.confidentialTransferFrom(buyer, escrow, amount)` (buyer must have set the escrow as ERC-7984 operator), computes `ok = FHE.eq(transferred, amount)` (ERC-7984 safe-math moves the full amount or 0, never partial), persists + `makePubliclyDecryptable(ok)`, stores `Deposit{buyer, amount, fundingOk, state=Pending}`.
  - `markFunding(rfqId, ok)` (called by RFQ after KMS verification), `settle(rfqId, winner, winningPrice)` (pay winner, `change = FHE.sub(amount, price)`, pay buyer the change — the auction's budget gate guarantees no underflow), `refund(rfqId)` (full budget on NO_WINNER or empty RFQ). Views: `getDeposit`, `fundingHandle`.
- `SottoRFQ.sol` (constructor `SottoRFQ(IConfidentialERC20 token_)`):
  - `createRfq`: persists inputs, `FHE.allow(budget, escrow)`, `escrow.deposit(...)` — the escrow holds **the same ciphertext** the auction compares bids against.
  - `attestFunding(id, handles, cleartexts, proof)`: **permissionless**; checks handle == `escrow.fundingHandle(id)`, `FHE.checkSignatures`, decodes `bool`; `true → Funded + RfqFunded`, `false → Unfunded + RfqUnfunded` (proof-of-funds with no amount revealed; an underfunded buyer's RFQ is dead and never touches other RFQs' escrow funds). Non-replayable.
  - `submitBid` / `close` require `funding == Funded` (`RfqNotFunded`).
  - `reclaimEmpty(id)`: buyer-only, after deadline, only if `Funded && bidCount == 0 && !closed` → `escrow.refund(id)`, marks NO_WINNER.
  - `finalizeReveal`: NO_WINNER → `escrow.refund(id)`; winner → `FHE.allow(winning.price, escrow)` then `escrow.settle(...)` atomically in the same tx. ACL to buyer + winning seller unchanged (owner still denied).
  - `RfqView` adds `funding` + `fundingOkHandle`.
- `contracts/mocks/MockConfidentialUSD.sol`: test-only ERC-7984 mock mirroring OZ `@openzeppelin/confidential-contracts@0.5.3` semantics (safe-math `_update`, operators, `confidentialTransfer`/`From`) + open `mint` faucet + test-only `exposeBalance(holder, observer)`.
- Bytecode size: `SottoRFQ` runtime **16,793 B** (EIP-170 limit 24,576), `SottoEscrow` 7,062 B (`node scripts/artifact-size.mjs`).

## Local tests — 23 passing (`npm test`)

- `FHECounter`: 3 tests.
- `SottoRFQ`: 11 tests (adapted to funded RFQs: mock token + operator + attestation in `createRfq` helper).
- `SottoEscrow`: **9 tests** — budget ciphertext identity + escrow balance + outsider-balance decryption denial; operator-approval required (missing or expired → revert); permissionless attestation opens bidding + cannot replay; **underfunded buyer → proven Unfunded, no bids/close/reclaim, other buyer's escrow funds untouched**; forged cleartext + wrong handle rejected; **atomic settlement** (winner +40,000, buyer 60,000 from 100,000, escrow 0, `WinnerPaid`, deposit Settled, balances readable only by holders, blindness intact, one-shot reveal, direct escrow calls from non-RFQ rejected); NO_WINNER full refund; zero-bid `reclaimEmpty` (buyer-only, after deadline, one-shot); reclaim refused when bids exist.
- **HCU (mock):** `close()` with 6 bids = **10,704,256 HCU**, depth **2,114,000** · `finalizeReveal` + escrow settlement = **1,334,096 HCU**, depth **586,000** (limits 20,000,000 / 5,000,000). Live 6-bid `close()` succeeded (1,601,104 gas).

## Scripts

| Script | What it does | Status |
|---|---|---|
| `scripts/spike.mjs` | Gate A: FHECounter encrypt → increment → decrypt | ✅ passed live |
| `scripts/token-spike.mjs` | USDCMock mint → shield → cUSDCMock transfer → decrypt checks | ✅ passed live |
| `scripts/sotto-testnet.mjs` | Full funded auction: mint → shield → `setOperator` → `createRfq` → public-decrypt funding bit → `attestFunding` → N bids → `close` → public-decrypt winner index → `finalizeReveal` (atomic escrow settlement) → balance + ACL + live-decryption-denial checks. Flags: `--sellers 3..6`, `--reuse <addr>`, `--resume <id> [--reveal-tx <hash>] [--buyer-before N] [--winner-before N]` | ✅ passed live (3 bids, 6 bids) |
| `scripts/artifact-size.mjs` | Runtime/creation bytecode sizes vs EIP-170 | ✅ |
| `scripts/balance.mjs`, `scripts/read-count.mjs`, `scripts/probe-tokens.mjs`, `scripts/probe-wrapper.mjs` | Wallet balance, FHECounter read, token probe, ERC-1967 implementation probe | ✅ |

All live scripts call `process.exit(0)` at the end — the SDK leaves a keep-alive handle open, so Node otherwise hangs on success.

## Gotchas found (live + tests)

- Official RPC `https://bsc-testnet.bnbchain.org` was unreliable/rate-limited on 2026-12-20 (returned 0 balance / HTTP failure). **Use `https://bsc-testnet-rpc.publicnode.com`** (set in `.env`, `.env.example`, scripts). Even publicnode occasionally drops a request → the live script retries `getBlock`.
- `publicnode` rejects wide `eth_getLogs` block ranges (`Invalid parameters`) → re-read events from a known tx receipt instead (resume path `--reveal-tx`).
- `decryptValues` returns **`number`** for small euint values, not `bigint` — cast with `BigInt()`.
- `sdk.decryption.decryptPublicValues` on an `ebool` returns `true`/`false` (normalize before use).
- The FHEVM mock user-decrypt helper signs with a wallet client, so it cannot decrypt **as a contract address** (e.g. the escrow's own balance). Tests use the mock token's test-only `exposeBalance(holder, observer)` to lend ACL to an observer wallet; the real cUSDCMock has no such function.
- FHE contracts that call FHE ops must inherit `ZamaMultiChainConfig` (otherwise `FHE.asEuint64`/`allowTransient` hit the zero-address ACL in tests and on-chain).
- ERC-7984 transfers require the token contract to hold ACL on the amount ciphertext → `FHE.allowTransient(amount, address(token))` before `confidentialTransfer` / `confidentialTransferFrom`.
- `USDCMock.mint(address,uint256)` is public; the escrow consumes cUSDCMock via `confidentialTransferFrom`, so the buyer sets the escrow as operator (`setOperator(escrow, uint48.max)`).
- Hardhat 3 does not auto-load `.env` — the config has a small loader.
- Solidity: an `error` and an `event` cannot share a name (`FundingResolved`).

## Wallets (testnet throwaways, gitignored state files)

- Owner/deployer: `0x65D3c0ceB69eC5Df8a39D053CF703148c39cF227` — **0.00175 tBNB left** (top up before the next live run; needs ~0.0015 to fund fresh seller dust + gas).
- Buyer: `0xe31D258140673614EC0195b1F2d20EB12EDE2b2A` (holds 5,000 cUSDCMock after RFQ #1).
- Sellers A–F: `0xCBc3…06e4`, `0xE599…F12f`, `0x92EE01D6…4108` (C, the winner, holds 80,000 cUSDCMock), `0xa629…eDf7`, `0xf317…17E9`, `0xF23E…7572`.
- State files: `.sotto-address` (now `0x11168c4b…b48f`), `.sotto-wallets.json` (buyer + 6 seller keys), `.spike-address`.

## Phase 0 evidence (kept for the record — old contract `0x99ff…8dac`)

- Gate A: `FHECounter` `0x7838b5cfc634520a6e1ad69dc39304acdf719bf2`; `increment` tx `0xb6a513ea…4420` (gas 327,043); count 1 → 2 via `sdk.decryptValues` (~3.4 s; first encrypt 19–34 s).
- Token spike: USDCMock mint `0xf43e…655c` → shield 1,000 cUSDCMock `0x1e12…8730` → `confidentialTransfer` 250 `0x473e…3a4` → 750 / 250; third-party decrypt denied `NOT_ENTITLED`.
- Phase 0 auction (unfunded, no escrow): RFQ #1 on `0x99ff…8dac` — `createRfq` `0x48cd…0681`, 3 bids, `close()` `0xf813…d90c` (gas 919,600), winner index 2, `finalizeReveal` `0x2c81…3cb5` (gas 449,873) → seller C; blindness denials as above.

## Next actions

1. **Next.js app** (Phase 2): buyer console / seller console / observer mode, funded flow (mint → shield → setOperator → createRfq → attestation → bids → close → reveal → balances), seeded demo mode, COOP/COEP headers, Nym `mix-fetch` transport.
2. Keep `BNB-Privacy-Hackathon/03-the-build.md` in sync (escrow + funding attestation done); write `PROOF.md` from this file + tx links.
3. Human actions: ask in BNB Hack Telegram whether one HackQuest project can go to multiple partner tracks; Zama office hours Dec 22 10:00 UTC (`luma.com/zama-bnb-workshop`).
4. Top up owner tBNB before any further live deployment.
