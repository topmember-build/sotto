# Security

## Status

Sotto is a hackathon build on BNB Smart Chain **testnet** (chain 97). It has not been audited and
is not deployed to mainnet. Do not put real funds through it.

## Reporting

Open a private security advisory on the repository (GitHub "Report a vulnerability") or contact
the team at the address listed on the project profile. Please do not open a public issue for an
exploitable bug before it is fixed.

## Scope

In scope:

- `contracts/SottoRFQ.sol`
- `contracts/SottoEscrow.sol`
- `scripts/nym/` (transport, bypass detector, key fetch, run scripts)
- `web/` (Next.js app: `/api/rpc` passthrough and client-side transaction construction)
- Deployed testnet contracts at the addresses below

Out of scope:

- The Zama FHEVM coprocessor, KMS, relayer and SDK, the cUSDCMock and USDCMock contracts, BNB Smart
  Chain testnet itself, and the Nym mixnet. Report those to their maintainers.
- Known limitations listed in [LIMITATIONS.md](LIMITATIONS.md) and [THREAT_MODEL.md](THREAT_MODEL.md),
  including sybil bids, budget probing across rounds, public chain metadata and the hosted web
  app's `/api/rpc` route.
- Testnet-only faucet and throwaway wallets committed nowhere in the repository.

## Deployments (BSC testnet, chain 97)

| Contract | Address |
|---|---|
| `SottoRFQ(cUSDCMock)` | `0x11168c4ba99335c0759b386f334cd4cbf471b48f` |
| `SottoEscrow` | `0xcc71Dc20D89C3f6b2F514B57CE0F53b233b55730` |
| cUSDCMock (settlement asset) | `0xbD875FBC6048461f703691793049Da082CeF9e78` |
| USDCMock (faucet token) | `0xF468c93b4F9c5Fc72698d0674B7C5c61ceD124DC` |

## Core invariants

1. **One ciphertext per budget.** The RFQ and the escrow reference the same budget handle.
2. **No bidding or settlement on unproven funds.** Bids and `close()` require `Funded`, which is
   set only by `attestFunding` after `FHE.checkSignatures` on the escrow's `fundingOk` handle.
3. **Proofs are bound to one handle and used once.** Handle equality is checked before signature
   verification; `FundingAlreadyResolved` and `AlreadyRevealed` stop reuse.
4. **Settlement is atomic with reveal.** `finalizeReveal` grants ACL on the winning price and calls
   `escrow.settle` in the same transaction. Either the winner is paid and the buyer gets encrypted
   change, or nobody is.
5. **The escrow is not underflowable.** The winner is always budget-gated (`price <= budget`), so
   `amount - winningPrice` is non-negative.
6. **Only the RFQ touches escrow funds.** Every escrow mutator is `onlyRfq`; deposit state moves
   only forward (`None -> Pending -> Funded/Unfunded -> Settled`).
7. **Zero-bid funds are recoverable.** `reclaimEmpty` returns the full budget to the buyer after
   the deadline and only when there are no bids.
8. **The owner has no special power.** No ACL entry, no privileged mutator, no upgrade path.
9. **Bids: one per address, at most six, never the buyer, never after the deadline.**
10. **Privacy by default.** Only `fundingOk` and `winnerIdx` are made publicly decryptable.

Each invariant has a test in `test/SottoRFQ.ts` or `test/SottoEscrow.ts`; the live runs repeat the
critical ones against the real relayer and KMS. See [PROOF.md](PROOF.md).

## Design controls

- **Reentrancy.** Escrow state is written before token calls (`Settled`), and the token is a fixed
  immutable address (cUSDCMock), not arbitrary calldata.
- **Access control.** `onlyRfq` on the escrow; `msg.sender == buyer` for `reclaimEmpty`; ownership
  checks inside the RFQ; ACL grants only to the addresses listed in [PRIVACY.md](PRIVACY.md).
- **Arithmetic.** `euint64` values with a hard budget gate; `uint8` indexes with a bound check;
  Solidity 0.8 checked arithmetic for plaintext counters.
- **Bounded loops.** `MAX_BIDS = 6` caps the `close()` loop so gas and HCU fit the FHEVM limits
  (measured 10,704,256 HCU for 6 bids against a 20,000,000 limit).
- **No trusted frontend.** Input proofs and KMS proofs are verified on chain; the web app holds no
  keys and has no server state.
- **Fail-closed network guard.** The mixnet client's fetch wrapper throws on non-allowlisted hosts
  and the bypass detector fails the run on any direct app-phase socket.

## Known limitations and residual risk

See [LIMITATIONS.md](LIMITATIONS.md) for the full list. The most important for a reviewer:

- No sybil resistance: one operator with several wallets can take several of the six slots.
- Budget probing across repeated rounds can narrow a buyer's budget range over time.
- Public chain metadata (addresses, timing, gas) is not hidden.
- Testnet dependencies: public RPC rate limits and txpool caps, a testnet relayer and KMS, and a
  faucet token. The recorded runs used `https://data-seed-prebsc-1-s1.bnbchain.org:8545` because
  `bsc-testnet-rpc.publicnode.com` intermittently rejected transactions with `txpool is full`.
- The hosted web app does not route through the mixnet; the Node reference client does.
- No external audit. Mainnet would require one, plus a production confidential settlement asset,
  a relayer SLA, and the identity / bond work for sellers.

## Dependencies

Pinned in `package.json` and `package-lock.json`: `@fhevm/solidity` 0.14.9, `@zama-fhe/sdk` 3.9.2,
`@nymproject/mix-fetch` 3.1.2, Hardhat 3 with `@fhevm/hardhat-plugin-v3`, solc 0.8.27, viem
2.55.19, Next.js 16.5.3, React 19.3.1. Review advisories with `npm audit` before any production
use.
