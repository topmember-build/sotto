# Sotto web app

Sealed-bid procurement on BNB Smart Chain testnet (chain 97). Next.js App Router, no database, no accounts, no
custodian. Every screen reads `SottoRFQ` directly.

| Route | What it does |
|---|---|
| `/` | Landing: the protocol, the "who learns what" matrix, live RFQs |
| `/buyer` | Buyer console: mint, shield, approve escrow, create a funded RFQ (auto funding attestation) |
| `/seller` | Seller console: funded RFQs grouped by open / deadline reached / settled |
| `/observer` | Public ledger, no wallet needed |
| `/rfq/[id]` | Full record: sealed bids, escrow, live ACL truth table, decrypt-your-own, every role-aware action (bid, close, reveal, reclaim, attest) |
| `/api/rpc` | Read-only BSC testnet JSON-RPC passthrough (method allowlist, 32 KiB body cap, best-effort rate limit) |
| `/api/sepolia` | Read-only Sepolia JSON-RPC passthrough for the FHE SDK's KMSGeneration key check |

## Design

"The quiet room": ink and bone paper, one vermilion seal accent, mint for verified facts. Fraunces for display,
Instrument Sans for prose, JetBrains Mono for anything the chain emits. Motion is CSS-only except for the scroll
reveal observer, and everything respects `prefers-reduced-motion`.

## Run it

```bash
cd web
npm install
npm run dev        # http://localhost:3000
# or
npm run build && npm run start
```

Requires Node 22+ and an EIP-1193 wallet (MetaMask etc.) switched to BSC testnet.

## Environment

| Variable | Default | Notes |
|---|---|---|
| `NEXT_PUBLIC_RPC_URL` | `https://bsc-testnet-rpc.publicnode.com` | Upstream RPC. Browser reads go through `/api/rpc` (same-origin read-only passthrough with retries); the server route prefers `RPC_URL` if set |
| `RPC_URL` | none | Optional server-only upstream override (e.g. a keyed RPC) used by `/api/rpc` |
| `SEPOLIA_RPC_URL` | `https://sepolia.drpc.org` | Server-only upstream for `/api/sepolia`, which carries the FHE SDK's KMSGeneration key check |
| `NEXT_PUBLIC_SOTTO_RFQ` | `0x088a1c5d93a06fe43a28dfbf3b845d34e4a842d3` | SottoRFQ(cUSDCMock) on BSC testnet |
| `NEXT_PUBLIC_SOTTO_ESCROW` | `0x6cE3f44522c5d0800ce3F209615ffb6Dab9c3dBE` | Escrow created by that SottoRFQ |

Headless deployments (Vercel etc.): the app is static pages + one dynamic route (`/rfq/[id]`) + two read-only
route handlers (`/api/rpc`, `/api/sepolia`). No other server state.

## How it talks to FHEVM

- `@zama-fhe/sdk@3.9.2` with the `bscTestnet` preset and the `web()` relayer.
- `sdk.encrypt({ values: [{ type: 'euint64', value }], contractAddress, userAddress })` builds the input proof in the
  browser; `SottoRFQ.createRfq` / `submitBid` consume it.
- Public decryptions (funding bit via `decryptPublicValues(fundingOkHandle)` to `attestFunding`; winner index via
  `decryptPublicValues(winnerIdxHandle)` to `finalizeReveal`) are done client-side and verified on-chain by
  `FHE.checkSignatures`.
- User decryptions (`sdk.decryption.decryptValues`) only succeed for handles the ACL allows the connected wallet to
  read. Unauthorised attempts surface the relayer's `NOT_ENTITLED` error verbatim.
- `COOP: same-origin` + `COEP: require-corp` headers are set in `next.config.ts` for the SDK's WASM crypto.

## ABIs

`src/lib/abi.ts` is generated from the Hardhat artifacts:

```bash
npm run compile          # in the repo root
npm run abi:web          # writes web/src/lib/abi.ts
```
