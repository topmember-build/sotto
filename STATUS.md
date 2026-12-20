# Sotto — Phase 0 status

_Last updated: 2026-12-20 (after live BSC testnet run)_

**Gate A: PASSED. Gate B: PASSED (mock HCU + live 3-bid close). Token spike: PASSED. Live SottoRFQ auction: PASSED.**

## Live evidence (BSC testnet, chain 97 — all txs `status=success`)

**SottoRFQ deployed at `0x99ff39aa77c07fabb5f9fdccec987b354dc08dac`** (owner `0x65D3…F227`, not the buyer).

### RFQ #1 — full auction (`node scripts/sotto-testnet.mjs`)

| Step | Tx | Gas |
|---|---|---|
| Buyer `createRfq` (encrypted budget 45,000 · weights 60/40) | `0x48cdba72452728cfb77664b3cc9eb671825ee8b3c0fa27ab3ef9f81b9fcb0681` | 588,320 |
| Seller A `submitBid` (42,000 · 20 days) | `0x7c1411aa82dfa9e162a874dacbf6d1704dca5dcc5a3211395395375d674f887e` | 479,047 |
| Seller B `submitBid` (44,000 · 5 days) | `0xf63f5751198978c22eee634853c07c2c82f0c8e20c176bbd6b5d9c1f318e61f2` | 464,457 |
| Seller C `submitBid` (40,000 · 30 days) | `0x88463e2da7acbf177014a1f1c420e65c404e1f9b9d5c2022551f274335565b3d` | 467,015 |
| Owner `close()` — FHE argmin + budget gate | `0xf81346d93cd266dbf39daf44208fe8e5564b9b5b0ba5f21d71d2ac4d54d1d90c` | 919,600 |
| KMS public-decrypt of winner index (`decryptPublicValues`) | — (8.6 s round-trip) → **index 2** | — |
| Owner `finalizeReveal()` — `checkSignatures` on-chain | `0x2c81030ac328562acaef297ff40b887cce298f2ae1cfc95040bd36a03c0f3cb5` | 449,873 |

Winner: **seller C `0x92EE01D6ED54E8cf532B8BEEC36319e884444108`** (the lowest weighted score, 2,401,200).

**Blindness on the live chain (ACL view + real relayer user-decrypt):**

| Check | Result |
|---|---|
| Winning amount readable by buyer | ALLOW — decrypted **40,000** |
| Winning amount readable by winning seller | ALLOW — decrypted **40,000** |
| Winning amount readable by contract owner | **DENY — `NOT_ENTITLED`** |
| Winning amount readable by losing seller A | **DENY — `NOT_ENTITLED`** |
| Losing bid (idx 0) readable by buyer | **DENY — `NOT_ENTITLED`** |
| Losing bid (idx 0) readable by owner | **DENY — `NOT_ENTITLED`** |
| Losing bid (idx 0) readable by winning seller C | **DENY — `NOT_ENTITLED`** |

A previous auction (RFQ #0) on the same contract also completed: close `0x817816e3…` → winner index 2 → finalizeReveal `0xd57b054b…`.

### Gate A — `FHECounter` lifecycle (`scripts/spike.mjs`)

- Counter deployed at `0x7838b5cfc634520a6e1ad69dc39304acdf719bf2`
- `increment` tx `0xb6a513ea7fbdd095c3c22530c9ba6c77e4b5a6e94eb6b762e909d971321f4420` (gas 327,043)
- `sdk.decryptValues` returned **2** (count went 1 → 2, ~3.4 s decrypt; first relayer encrypt ~19–34 s)

### Token spike — `cUSDCMock` (`scripts/token-spike.mjs`)

| Step | Tx | Result |
|---|---|---|
| `USDCMock.mint(address,uint256)` is **open** | `0xf43ed1ee6cfecbcf445356e063a0cf93a66e91d6231aa4328bea79a7fffd655c` | 1,000 USDCMock |
| Shield 1,000 USDCMock → cUSDCMock | `0x1e12f3aeabe5b169bd8abb20d683a6aba317fd7736a5c7020419062df2d08730` | 1,000 cUSDCMock (~5 s) |
| `confidentialTransfer` 250 to fresh wallet `0x5041…4cC3` | `0x473e8e251cb113d883fd1742170ea1ec52b17f655ae5f17ae1e65043705803a4` | 750 / 250 (~27 s) |
| Third party decrypts recipient balance | — | denied `NOT_ENTITLED` |

State files (gitignored): `.sotto-address`, `.sotto-wallets.json` (buyer + 3 seller throwaway keys), `.spike-address`.
Owner wallet: `0x65D3c0ceB69eC5Df8a39D053CF703148c39cF227`, **~0.0044 tBNB left**.

## Local tests — 14 passing (`npm test`)

- `FHECounter`: 3 tests.
- `SottoRFQ`: 11 tests — full auction, budget gate, NO_WINNER path, blindness (owner / losing seller / stranger denied by ACL **and** by decryption endpoint), forged-proof + replay rejection, 6-bid cap, rule reverts.
- **Gate B (mock HCU):** `close()` with 6 bids = **10,704,256 HCU**, depth **2,114,000** (limits 20,000,000 / 5,000,000). A live 6-bid `close()` has not been run yet; the live 3-bid close used 919,600 gas.

## Scripts

| Script | What it does | Status |
|---|---|---|
| `scripts/spike.mjs` | Gate A: FHECounter encrypt → increment → decrypt | ✅ passed live |
| `scripts/token-spike.mjs` | USDCMock mint → shield → cUSDCMock transfer → decrypt checks | ✅ passed live |
| `scripts/sotto-testnet.mjs` | Full Sotto auction on the live relayer/KMS incl. blindness checks | ✅ passed live |
| `scripts/balance.mjs` | Wallet balance/nonce across 3 RPCs | ✅ |
| `scripts/read-count.mjs` | Read + timed decrypt of FHECounter | ✅ |
| `scripts/probe-tokens.mjs` | Token metadata probe | ✅ |

All scripts call `process.exit(0)` at the end — the SDK leaves a keep-alive handle open, so Node otherwise hangs on success.

## Gotchas found on the live chain

- The official RPC `https://bsc-testnet.bnbchain.org` was unreliable/rate-limited on 2026-12-20 (returned 0 balance / HTTP failure). **Use `https://bsc-testnet-rpc.publicnode.com`** (set in `.env` and `.env.example`).
- `decryptValues` returns **`number`** for small euint values, not `bigint` — cast with `BigInt()`.
- `USDCMock.mint(address,uint256)` is public — anyone can mint test USDCMock for the token spike.
- Hardhat 3 does not auto-load `.env` — the config has a small loader.

## Next actions

1. Phase 1: `SottoEscrow.sol` (hold cUSDCMock, release on reveal via handle-based confidential transfer, encrypted refund if NO_WINNER) + tests.
2. Live 6-bid `close()` to confirm real on-chain HCU under the 20M limit (script generalisation: N sellers).
3. Ask in BNB Hack Telegram: *can one HackQuest project go to multiple partner tracks?* Zama office hours Dec 22, 10:00 UTC (`luma.com/zama-bnb-workshop`).
4. Next.js app: buyer console / seller console / observer mode with Nym `mix-fetch` transport.
