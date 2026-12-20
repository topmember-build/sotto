# Sotto — Phase 0 status

_Last updated: 2026-12-20_

## Done

| Step | Status | Evidence |
|---|---|---|
| Hardhat 3 + `@fhevm/hardhat-plugin-v3` template installed, local FHEVM tests pass | ✅ | `npm test` → 3 `FHECounter` + 11 `SottoRFQ` passing |
| BSC testnet (chain 97) network wired into `hardhat.config.ts` | ✅ | `bscTestnet` network; `.env` loaded explicitly (Hardhat 3 does not) |
| `@zama-fhe/sdk@3.9.2` installed, `bscTestnet` preset confirmed | ✅ | `import { bscTestnet } from '@zama-fhe/sdk/chains'` |
| **`contracts/SottoRFQ.sol`** written (FHEVM 0.14.9, inherits `ZamaMultiChainConfig`) | ✅ | compiles with solc 0.8.27 |
| `test/SottoRFQ.ts` — full auction, budget gate, NO_WINNER, blindness, replay guard, 6-bid cap | ✅ | 11 tests passing |
| **Gate B — HCU budget measured** | ✅ | `close()` with 6 bids = **10,704,256 HCU**, depth **2,114,000** (limits 20,000,000 / 5,000,000) — matches the 10.7M analytical estimate |
| Typecheck clean (`tsc --noEmit`) | ✅ | |
| `scripts/spike.mjs` — on-chain lifecycle script (`sdk.encrypt` → `increment` → `decryptValues`) | ⏳ blocked on tBNB | script runs, stops at "balance 0 tBNB" |
| `scripts/token-spike.mjs` — day-2 script: USDCMock → `cUSDCMock` shield → `confidentialTransfer` → holder-only decrypt | ⏳ written, awaits tBNB | syntax-checked; USDCMock mint path is attempted gracefully |
| `scripts/probe-tokens.mjs` — live metadata check | ✅ | USDCMock 6 dp; cUSDCMock underlying = USDCMock (minimal-proxy wrapper) |

## Blocked / needs a human

The throwaway deployer wallet has **0 tBNB** and the faucets need a browser (wallet connect / captcha):

```
address : 0x65D3c0ceB69eC5Df8a39D053CF703148c39cF227
source  : https://www.bnbchain.org/en/testnet-faucet
          or https://faucets.chain.link/bnb-chain-testnet
```

Once funded:

```bash
npm run spike          # encrypts, submits increment(), user-decrypts, asserts 1 is read back
npm run spike -- --deploy   # ignore cached .spike-address, deploy fresh
```

This proves **Gate A** (encrypted write + authorized read on the real BSC testnet relayer/KMS).

## What the tests prove (and don't)

**Proven locally against the FHEVM mock (`@fhevm/sdk` cleartext mode):**
- Encrypted weighted-score argmin picks the right winner.
- The budget gate is enforced on ciphertext (an over-budget cheapest bid cannot win).
- `NO_WINNER` path returns zero address and a zero winning handle.
- After reveal the winning amount is readable by **buyer and winner only** — the contract owner, losing sellers and a stranger are denied by the ACL **and** by the decryption endpoint.
- Losing bids are never readable by the buyer, the owner, or other sellers.
- Forged decryption proofs, wrong handle lists, and proof replay are rejected.
- `close()` with 6 bids is within the BSC testnet HCU limits.

**Not yet proven (needs testnet):**
- The real relayer + KMS accept the `SottoRFQ` proof flow on chain 97 (Gate A).
- Real on-chain HCU for `close()` matches the mock's 10.7M (the mock mirrors coprocessor costs, but only testnet is authoritative).
- `cUSDCMock` wrap / confidential transfer (Phase 0 day 2, still to do).

## Next actions

1. **Human:** fund `0x65D3c0ceB69eC5Df8a39D053CF703148c39cF227` with tBNB → run `npm run spike`.
2. Ask in the BNB Hack Telegram: *can one HackQuest project be submitted to multiple partner tracks?*
3. Register for Zama office hours (Dec 22, 10:00 UTC) — `luma.com/zama-bnb-workshop`.
4. Phase 0 day 2: wrap `USDCMock` → `cUSDCMock`, `confidentialTransfer` between two wallets, confirm third wallet sees only a handle.
5. Phase 1: `SottoEscrow.sol` + `finalizeReveal` wiring + `@zama-fhe/sdk` script for the 3-step public reveal.

## Repo notes

- `.env` holds a **throwaway** testnet key only (gitignored). Never reuse on mainnet.
- Template tasks under `tasks/` are untouched (`npm run deploy:bscTestnet` deploys `FHECounter`).
- `artifacts/` is gitignored; `npm run compile` regenerates it.
