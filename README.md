# Sotto: Name your price. Not your limit.

**Confidential RFQ on BNB Chain.** Buyers post a job with an encrypted budget and encrypted
scoring weights. Sellers bid with encrypted prices and delivery times. FHEVM scores every bid,
enforces the budget and picks the winner without decrypting anything. Losing bids are never
decryptable. Not by the buyer. Not by the platform. Not by the contract owner.

**FHE hides the numbers. Nym hides the messenger.**

| | |
|---|---|
| Live app | https://sotto-eight-iota.vercel.app |
| Code | https://github.com/topmember-build/sotto |
| Network | BNB Smart Chain testnet (chain 97) |
| Routing report | [ROUTING.md](ROUTING.md) |
| Architecture | [ARCHITECTURE.md](ARCHITECTURE.md) |
| Privacy design: who can decrypt what | [PRIVACY.md](PRIVACY.md) |
| Threat model | [THREAT_MODEL.md](THREAT_MODEL.md) |
| Security and invariants | [SECURITY.md](SECURITY.md) |
| Proof of every claim | [PROOF.md](PROOF.md) |
| Limits and what still leaks | [LIMITATIONS.md](LIMITATIONS.md) |
| Contracts | `contracts/SottoRFQ.sol`, `contracts/SottoEscrow.sol` |
| Web app | `web/` (Next.js 16, React 19, viem, `@zama-fhe/sdk`) |
| Mixnet client | `scripts/nym/` (`@nymproject/mix-fetch`) |

## Who learns what

| | Buyer | Winning seller | Losing seller | Owner / platform | Public chain |
|---|---|---|---|---|---|
| Budget | yes | no | no | no | no |
| Weights | yes | no | no | no | no |
| Own bid | n/a | yes | yes | no | no |
| Competing bids | no | no | no | no | no |
| Winner identity | yes | yes | yes | yes | yes |
| Winning amount | yes | yes | no | no | no |

## How a deal runs

1. **Buyer funds.** Mints USDCMock, shields it to cUSDCMock (ERC-7984), and sets the escrow as
   operator.
2. **Buyer posts the RFQ.** Encrypted budget and weights go in, and the escrow pulls the budget
   ciphertext in the same transaction. The buyer never reveals the number.
3. **KMS attests funding.** The KMS public-decrypts one bit (`funded: true/false`), and anyone
   relays the proof with `attestFunding()`. Proof of funds without revealing the amount.
4. **Sellers bid sealed.** Each bid is an encrypted `(price, deliveryDays)` pair. Nobody sees it,
   including the buyer.
5. **Deadline passes, `close()` scores in FHE.** The contract computes a weighted score per bid,
   gates on `price <= budget`, and picks the lowest eligible score using encrypted comparisons.
6. **KMS public-decrypts only the winner index.** `finalizeReveal()` verifies the proof on-chain
   and settles atomically in escrow: the winner is paid, and the buyer's encrypted change is
   refunded. Losing bids stay ciphertexts forever.

## Why FHE is load-bearing

Hash commitments cannot compute a score without revealing the bids. ZK proves statements about
your own secret, not joint computation over other people's secrets. A TEE reintroduces the trusted
operator the product exists to remove. A mixer hides the messenger, not the numbers. FHE is the
only primitive that gives a publicly verifiable computation over mutually secret inputs with no
trusted party.

## Why BNB Chain

FHE scoring is gas-heavy, and BSC's sub-cent fees make an encrypted auction viable. A live 6-bid
`close()` (the contract cap) used 1,601,104 gas. Settlement is in cUSDCMock, a confidential
ERC-7984 token.

## Why Nym

FHE alone is defeated by traffic correlation: if a bid transaction and a wallet's RPC session
share an IP and a timestamp, the bidder is identified without breaking any cryptography. The
reference client in `scripts/nym/` routes every application request (RPC reads and writes, relayer
encryption, FHE key and CRS download, decryption) through the Nym mixnet, and a socket-level
bypass detector fails the run if anything goes direct. See [ROUTING.md](ROUTING.md).

## Deployed on BSC testnet (97)

| Contract | Address |
|---|---|
| `SottoRFQ(cUSDCMock)` | `0x11168c4ba99335c0759b386f334cd4cbf471b48f` |
| `SottoEscrow` (created in the constructor) | `0xcc71Dc20D89C3f6b2F514B57CE0F53b233b55730` |
| cUSDCMock (confidential settlement asset) | `0xbD875FBC6048461f703691793049Da082CeF9e78` |
| USDCMock (public faucet token) | `0xF468c93b4F9c5Fc72698d0674B7C5c61ceD124DC` |

Live RFQs #0 (3 bids) and #1 (6 bids) are funded, settled and readable in the app. RFQ #3 (3
bids) is the GATE D run: funded, settled and verified end to end over the Nym mixnet. RFQ #2 was
the first, interrupted GATE D attempt: funded, 0 bids, deadline passed, reclaimable by its buyer.

## Repository layout

```
contracts/          SottoRFQ.sol (sealed-bid auction + FHE scoring), SottoEscrow.sol (funds)
test/               Hardhat tests: 23 passing (FHECounter, SottoRFQ, SottoEscrow)
scripts/            Live testnet runs: sotto-testnet.mjs (full auction), spike.mjs, token-spike.mjs
scripts/nym/        Nym mixnet client: transport, bypass detector, FHE key fetch, latency, GATE D
web/                Next.js app: landing, buyer / seller / observer consoles, RFQ detail, /api/rpc
evidence/nym/       Raw Nym evidence: IP diff, latency, key fetch log, GATE D log
ROUTING.md          Flow inventory, bypass detector, source-IP diff, latency, limits
ARCHITECTURE.md     Contracts, clients and lifecycle; where the mixnet boundary sits
PRIVACY.md          Disclosure matrix and every decryption right in the system
THREAT_MODEL.md     Adversaries, what each learns, contract attacks and mitigations
SECURITY.md         Invariants, design controls, scope, reporting
PROOF.md            Every claim mapped to a test, a live transaction or a saved log
```

## Run it

```bash
# contracts and tests
npm install
npm run compile
npm test

# web app (http://localhost:3000)
cd web
npm install
npm run dev
```

Live testnet scripts read `BSC_TESTNET_PRIVATE_KEY` and `BSC_TESTNET_RPC_URL` from `.env`. The
mixnet scripts bring up a real Nym tunnel and take minutes, not seconds:

```bash
node --test scripts/nym/bypass.test.mjs      # detector unit tests
node scripts/nym/echo-ip.mjs                 # source IP direct vs mixnet
node scripts/nym/warm-key.mjs                # fetch FHE key + CRS over the mixnet
node scripts/nym/latency.mjs --runs 5 --save # direct vs mixnet latency
node scripts/nym/rfq-e2e.mjs --save          # full RFQ over the mixnet (GATE D)
```

On the public mixnet a tunnel setup attempt occasionally times out before the tunnel is ready.
Wrap any live script in the fresh-process supervisor, which retries only that setup failure:

```bash
node scripts/nym/supervise.mjs -- node scripts/nym/rfq-e2e.mjs --save
```

## Status and limits

Testnet only. The hosted web app is a browser showcase that reads chain state through a
same-origin `/api/rpc` route; the mixnet guarantee is made and tested by the Node reference client
in `scripts/nym/`. See [LIMITATIONS.md](LIMITATIONS.md) for what still leaks, and
[ROUTING.md](ROUTING.md) for the measured cost of the mixnet.

## License

The repository is licensed under the BSD 3-Clause Clear License in [LICENSE](LICENSE), inherited
from the Zama FHEVM Hardhat template (`zama-ai/fhevm-hardhat-template`).
