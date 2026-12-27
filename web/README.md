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
| `/api/rpc` | Read-only BSC testnet JSON-RPC passthrough (method allowlist, streaming 32 KiB body cap, 1 MiB response cap, bounded per-client rate limit, one retry) |
| `/api/sepolia` | Read-only Sepolia JSON-RPC passthrough for the FHE SDK's KMSGeneration key check (same limits) |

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
| `TRUST_PROXY_HEADERS` | none | Set to `1` only behind a reverse proxy that overwrites `x-real-ip`. Vercel platform headers (`x-vercel-id`, `x-vercel-forwarded-for`, `x-real-ip`) are trusted automatically; a direct `next start` falls back to one shared rate-limit bucket key |

Headless deployments (Vercel etc.): the app is static pages + one dynamic route (`/rfq/[id]`) + two read-only
route handlers (`/api/rpc`, `/api/sepolia`). There is no database or stored user data; the only server memory is
the per-instance rate-limit bucket table (at most 5,000 entries, oldest evicted).

Proxy hardening: request bodies are read as a stream and cancelled above 32 KiB (a declared `Content-Length` is
checked first); upstream responses are read as a stream and cancelled above 1 MiB; `eth_getLogs` requires hex
`fromBlock`/`toBlock` within 2,000 blocks; `eth_getProof` and `eth_getBlockReceipts` are not on the allowlist;
each request tries the upstream at most twice with a 15 s timeout. Client keys come only from headers written by
the hosting platform (`x-vercel-id` present) or from `x-real-ip` when `TRUST_PROXY_HEADERS=1`; spoofed
`x-forwarded-for`, `x-real-ip` or `x-vercel-forwarded-for` headers on a direct server do not create new buckets.

## How it talks to FHEVM

- `@zama-fhe/sdk@3.9.2` with the `bscTestnet` preset and the `web()` relayer.
- `sdk.encrypt({ values: [{ type: 'euint64', value }], contractAddress, userAddress })` builds the input proof in the
  browser; `SottoRFQ.createRfq` / `submitBid` consume it.
- Public decryptions (funding bit via `decryptPublicValues(fundingOkHandle)` to `attestFunding`; winner index via
  `decryptPublicValues(winnerIdxHandle)` to `finalizeReveal`) are done client-side and verified on-chain by
  `FHE.checkSignatures`.
- User decryptions (`sdk.decryption.decryptValues`) only succeed for handles the ACL allows the connected wallet to
  read. Unauthorised attempts surface the relayer's `NOT_ENTITLED` error verbatim.
- `COOP: same-origin` + `COEP: require-corp` headers are set in `next.config.ts` for the SDK's WASM crypto, together
  with `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`,
  `Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=()` and
  `Content-Security-Policy: frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'`.
  `poweredByHeader` is `false`. HSTS is supplied by the hosting platform (verified on the production alias).

## ABIs

`src/lib/abi.ts` is generated from the Hardhat artifacts:

```bash
npm run compile          # in the repo root
npm run abi:web          # writes web/src/lib/abi.ts
```
