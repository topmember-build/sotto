# Sotto

**Name your price. Not your limit.**

Sotto is a confidential RFQ (sealed-bid procurement) protocol on BNB Smart Chain. A buyer posts a
job with an encrypted budget and encrypted scoring weights. Sellers submit encrypted prices and
delivery times. Zama FHEVM scores every bid, enforces the budget and picks the winner without
decrypting any bid. Losing bids are never decryptable, by anyone. A Nym mixnet reference client
hides who sent which request.

| | |
|---|---|
| **Live app** | https://sotto-eight-iota.vercel.app |
| **Code** | https://github.com/topmember-build/sotto |
| **Network** | BNB Smart Chain testnet (chain 97) |
| **Nym routing report** | [ROUTING.md](ROUTING.md) |
| **Proof of every claim** | [PROOF.md](PROOF.md) |
| **`SottoRFQ`** | `0x11168c4ba99335c0759b386f334cd4cbf471b48f` |
| **`SottoEscrow`** | `0xcc71Dc20D89C3f6b2F514B57CE0F53b233b55730` (created inside the `SottoRFQ` constructor) |
| **Settlement asset** | cUSDCMock `0xbD875FBC6048461f703691793049Da082CeF9e78` (ERC-7984) |
| **Tracks** | Zama (FHE core) and Nym (mixnet transport), one build |

**Contents:** [Why Sotto exists](#why-sotto-exists) · [What it does](#what-it-does) ·
[Try it now](#try-it-now-for-judges) · [Live on BSC testnet](#what-is-live-on-bsc-testnet) ·
[Who learns what](#who-learns-what) · [How it works](#how-it-works) ·
[The Nym layer](#the-nym-layer-hiding-the-messenger) · [Repository layout](#repository-layout) ·
[Run it](#run-it) · [Verification and proof](#verification-and-proof) ·
[Security and limits](#security-model-and-limits) · [Track fit](#track-fit-and-judging-map) ·
[FAQ](#faq) · [License](#license-and-credits)

---

## Why Sotto exists

Procurement is a market where privacy changes the price. If a buyer's budget is public, every
seller bids at the ceiling. If losing bids are published, competitors can match prices and a
cartel defection is permanently visible. A transparent on-chain RFQ is a spreadsheet anyone can
read, and the same wallet's RPC session usually identifies the bidder at the exact block.

Existing fixes do not close this:

- **Commit-reveal** reveals every bid at the end, which is the leak that enables price matching.
- **A mixer or private RPC** hides the messenger but leaves the numbers in plaintext on chain.
- **A TEE** reintroduces a trusted operator, the thing the product exists to remove.
- **ZK** proves statements about your own secret, not a joint computation over other people's
  secrets.

Sotto splits the problem into two independent layers:

- **FHE hides the numbers.** The auction logic itself runs over ciphertexts on Zama FHEVM: scoring,
  budget gate, argmin and access control are computed without decrypting a bid. Only two values
  per RFQ are ever publicly decrypted: one bit saying the escrow funded fully, and the winner
  index. Losing bids stay ciphertexts forever.
- **Nym hides the messenger.** On-chain addresses and timing remain public. The Node reference
  client sends every application request (BSC RPC reads and writes, relayer encryption and
  decryption, FHE key and CRS download, Sepolia key verification) through the Nym mixnet, and a
  socket-level bypass detector fails the run if anything opens a direct connection after the
  tunnel is ready.

"Name your price. Not your limit." means the seller names one price without learning the buyer's
ceiling, and the buyer names a budget without it becoming the clearing price.

Sotto is built for small agencies and freelance teams bidding for on-chain work, and for
autonomous agents that need to buy or sell services without publishing their reservation price.

---

## What it does

- **Encrypted RFQ.** The buyer posts an encrypted budget and encrypted scoring weights
  (`wPrice`, `wSpeed`) with a deadline.
- **Proof of funds without proof of balance.** At creation the escrow pulls the budget ciphertext
  from the buyer, so the auction and the escrow hold the same ciphertext handle. The KMS
  public-decrypts one bit (`funded: true/false`) and anyone relays it on-chain with
  `attestFunding()`. Bidding opens only on `true`; an underfunded RFQ is dead and moves no funds.
- **Sealed bids.** Sellers submit encrypted `(price, deliveryDays)` pairs. Up to 6 bids per RFQ.
  Nobody sees a bid, including the buyer and the contract owner.
- **Encrypted scoring and selection.** After the deadline anyone can call `close()`. The contract
  computes `score = wPrice * price + wSpeed * deliveryDays`, gates each bid on
  `price <= budget`, and picks the lowest eligible score with encrypted comparisons. If no bid is
  within budget, `NO_WINNER` survives.
- **Minimal reveal and atomic settlement.** The KMS public-decrypts only the winner index.
  `finalizeReveal()` verifies the KMS proof on-chain and settles in the same transaction: the
  winner is paid the winning price and the buyer receives the encrypted change. If there were no
  bids, the buyer alone can call `reclaimEmpty()` after the deadline.
- **Readable privacy.** On-chain ACL views (`isBudgetReadable`, `isPriceReadable`) and real relayer
  answers (`NOT_ENTITLED`) let anyone check who can decrypt what.
- **A working web app.** Buyer console, seller console, a public observer ledger that needs no
  wallet, and a per-RFQ record with sealed bids, escrow state, a live ACL truth table,
  role-aware actions and a "try to decrypt it anyway" button.
- **A tested mixnet client.** Fail-closed transport, socket-level bypass detector, ranged FHE
  key and CRS fetch, latency harness, and a complete funded RFQ executed over the mixnet.

---

## Try it now (for judges)

| Time | What to do | Where | What you should see |
|---|---|---|---|
| 30 s | Open the public ledger. No wallet needed. | https://sotto-eight-iota.vercel.app/observer | Every live RFQ with its sealed budget handle, public funding bit, state and winner. RFQ #0, #1 and #3 are settled; #2 is funded with 0 bids and can be reclaimed by its buyer. |
| 2 min | Open the 6-bid maximum auction and the mixnet auction. No wallet needed. | [/rfq/1](https://sotto-eight-iota.vercel.app/rfq/1) and [/rfq/3](https://sotto-eight-iota.vercel.app/rfq/3) | Sealed bid chips, the escrow card (RFQ budget handle equals escrow deposit handle), the live ACL truth table (owner and losing sellers denied), and a plain statement of what the public learns. |
| 2 min | Run the contract tests. | `npm install && npm test` | 23 passing tests (FHECounter 3, SottoRFQ 11, SottoEscrow 9), including underfunded, zero-bid, forged-proof and blindness cases. |
| 5 min | Read the live transactions. | [PROOF.md](PROOF.md) | Every step of RFQ #0 (3 bids), #1 (6 bids) and #3 (GATE D over the mixnet) with tx hashes, gas, balances and denials. |
| 5 min | Check the chain yourself. | `SottoRFQ` at `0x11168c4ba99335c0759b386f334cd4cbf471b48f` | `isBudgetReadable(1, owner)` is `false`; `isPriceReadable(1, 0, buyer)` is `false`; `isPriceReadable(1, 2, buyer)` is `true`. |
| 10 min | Follow the Nym evidence. | [ROUTING.md](ROUTING.md), `evidence/nym/` | Flow inventory, IP diff, latency table, cold key fetch, bypass detector test and GATE D results. |

**With a wallet (MetaMask or any EIP-1193 wallet on BSC testnet, chain 97):**

1. Get tBNB from the BNB testnet faucet for gas.
2. Open [/buyer](https://sotto-eight-iota.vercel.app/buyer): mint USDCMock (open faucet), shield it
   to cUSDCMock, approve the escrow as operator, enter budget, weights and window. The app
   encrypts the inputs in the browser, calls `createRfq`, public-decrypts the funding bit and
   relays `attestFunding`.
3. Open [/seller](https://sotto-eight-iota.vercel.app/seller), pick a funded RFQ and submit an
   encrypted bid before its deadline.
4. On an RFQ page (for example [/rfq/3](https://sotto-eight-iota.vercel.app/rfq/3)), anyone can
   `close()` after the deadline, public-decrypt the winner index and call `finalizeReveal()`.
5. Press "try to decrypt it anyway" as a wallet with no ACL right: the relayer answers
   `NOT_ENTITLED`.

**One honest caveat.** The agent harness that built this has no EIP-1193 wallet, so the
wallet-connected click paths and the under-90-second stranger walkthrough (GATE C) were not
verified by an agent. The same SDK calls those buttons wrap are exercised live by
`scripts/sotto-testnet.mjs` and `scripts/nym/rfq-e2e.mjs`.

---

## What is live on BSC testnet

| Contract | Address | Notes |
|---|---|---|
| `SottoRFQ(cUSDCMock)` | `0x11168c4ba99335c0759b386f334cd4cbf471b48f` | Deployment tx `0xd342e717...56c2`, gas 5,431,085. Runtime 16,793 B (EIP-170 limit 24,576). |
| `SottoEscrow` | `0xcc71Dc20D89C3f6b2F514B57CE0F53b233b55730` | Created inside the `SottoRFQ` constructor, so it cannot be swapped. Runtime 7,062 B. |
| cUSDCMock | `0xbD875FBC6048461f703691793049Da082CeF9e78` | ERC-7984 confidential token. Settlement asset. |
| USDCMock | `0xF468c93b4F9c5Fc72698d0674B7C5c61ceD124DC` | Public faucet token behind cUSDCMock; `mint` is open. |

Live RFQs on that deployment:

| RFQ | Bids | Encrypted budget | Outcome | What it demonstrates |
|---|---|---|---|---|
| #0 | 3 | 45,000 cUSDCMock | Seller C wins at 40,000. Buyer 45,000 to 5,000; C 0 to 40,000; losing seller A balance handle `0x0`. | First full funded auction: escrow, KMS funding attestation, FHE close, atomic settlement, live denials. |
| #1 | 6 (the cap) | 45,000 cUSDCMock | Seller C wins at 40,000. Live 6-bid `close()` used 1,601,104 gas. Bid D at 46,000 was excluded by the encrypted budget gate. | Maximum-size auction under the 20M HCU limit. |
| #2 | 0 | 1,000 cUSDCMock | Funded, deadline passed, 0 bids. Buyer can call `reclaimEmpty(2)`. | First GATE D attempt; it exposed the stalled-request failure that led to `createResilientFetch`. |
| #3 | 3 | 1,000 cUSDCMock | Seller C wins at 900. Buyer 4,000 to 3,100; C 80,000 to 80,900; losing seller handle `0x0`. 229 mixnet calls, 0 bypasses. | GATE D: complete RFQ over the Nym mixnet, 13 of 13 checks `[ok]`. |

Amounts in the table come from the run logs. On chain they exist only as ciphertext handles; the
only publicly decrypted values per RFQ are the funding bit and the winner index. Tx hashes (as
recorded by the run scripts), gas and balances: [PROOF.md](PROOF.md) section 2.

---

## Who learns what

| Data | Buyer | Winning seller | Losing seller | Owner / platform | Escrow contract | Public |
|---|:---:|:---:|:---:|:---:|:---:|:---:|
| Budget | yes | no | no | no | ciphertext access only | no |
| Weights | yes | no | no | no | no | no |
| Own bid | n/a | yes | yes | no | no | no |
| Winning bid price | after reveal | after reveal | no | no | ciphertext access for settlement only | no |
| Losing bid | no | no | own bid only | no | no | no |
| Funding bit | yes | yes | yes | yes | n/a | yes |
| Winner index and winner address | yes | yes | yes | yes | n/a | yes |
| Bidder addresses and bid count | yes | yes | yes | yes | n/a | yes |

The escrow is code: it holds ACL on the budget ciphertext and, at reveal, on the winning price
ciphertext so the token can compute transfers. It has no key and never calls decrypt. The contract
owner appears in no ACL. Every decryption right, right by right: [PRIVACY.md](PRIVACY.md).

---

## How it works

### Lifecycle

1. **Buyer funds.** Mints USDCMock, shields it to cUSDCMock (ERC-7984), and sets the escrow as
   operator.
2. **Buyer posts the RFQ.** `createRfq` stores the encrypted budget and weights and calls
   `escrow.deposit`, which pulls the budget with `confidentialTransferFrom`. The RFQ and the
   escrow now reference the same ciphertext handle, not two copies.
3. **KMS attests funding.** The escrow computes `fundingOk = FHE.eq(transferred, amount)` and
   makes that one bit publicly decryptable. The KMS public-decrypts it; anyone relays the proof to
   `attestFunding()`, which checks it on-chain with `FHE.checkSignatures`. `true` opens bidding;
   `false` marks the RFQ `Unfunded` forever.
4. **Sellers bid sealed.** `submitBid` takes encrypted `(price, deliveryDays)` plus an input proof
   bound to the contract and the seller. One bid per address, the buyer cannot bid, maximum 6.
5. **Deadline passes, `close()` scores in FHE.** For each bid: `score = wPrice * price + wSpeed *
   deliveryDays`, `withinBudget = price <= budget`, `better = withinBudget AND score < bestScore`.
   `bestScore` and `winnerIdx` are updated with encrypted selects. Strict `<` sends an exact tie to
   the earlier bid. The loop is fixed over `bidCount` with no data-dependent branching.
6. **KMS public-decrypts only the winner index.** `close()` makes `winnerIdx` (and nothing else)
   publicly decryptable.
7. **Reveal and settle atomically.** `finalizeReveal()` checks the KMS proof and the handle. For a
   winner it grants the winning price ciphertext to the buyer, the winning seller and the escrow
   (never the owner, never the public), then calls `escrow.settle`: the winner is paid and
   `change = budget - winningPrice` is computed under FHE and paid to the buyer. `NO_WINNER`
   refunds the full budget. With zero bids, the buyer calls `reclaimEmpty()` after the deadline.

### Encrypted scoring and gas

- Score is linear: `wPrice * price + wSpeed * deliveryDays`, all `euint64`.
- Budget is a hard gate, not a penalty: a bid above budget can never win.
- `MAX_BIDS = 6`, `NO_WINNER = 255`. The cap comes from the FHEVM HCU limit: a 6-bid `close()`
  measures 10,704,256 HCU and depth 2,114,000 in the mock estimator (limits 20,000,000 and
  5,000,000), and it succeeded live on BSC testnet.
- `finalizeReveal()` plus escrow settlement measures 1,334,096 HCU, depth 586,000.
- BSC's low fees make the encrypted loop practical: the live 6-bid `close()` cost 1,601,104 gas.

### Proof of funds without proof of balance

ERC-7984 safe-math moves either the full amount or zero, never a partial amount. The escrow
compares what actually moved with the requested budget (`FHE.eq`) and publishes one bit. A short
buyer is proven `Unfunded` without revealing any balance, gets no bids and no close, and cannot
touch another RFQ's escrow funds. This closes the silent-partial-deposit hole without adding a
trusted party.

### Contract surface

| Function | Who can call it | What it does |
|---|---|---|
| `createRfq(encBudget, encWPrice, encWSpeed, proof, deadline)` | Buyer | Stores encrypted inputs, pulls the budget into escrow, makes the funding bit publicly decryptable. |
| `attestFunding(id, handles, cleartexts, proof)` | Anyone, once | Verifies the KMS proof on-chain, sets `Funded` or `Unfunded`, emits `RfqFunded` / `RfqUnfunded`. |
| `submitBid(id, encPrice, encDays, proof)` | Any seller except the buyer, once, before deadline, while `Funded` and `bidCount < 6` | Stores a sealed bid and grants ACL on it to its seller. |
| `close(id)` | Anyone, once, after deadline, while `Funded` and with at least one bid | FHE scoring, budget gate, argmin; makes only `winnerIdx` publicly decryptable. |
| `finalizeReveal(id, handles, cleartexts, proof)` | Anyone, once, after `close` | Verifies the winner index proof; pays the winner and refunds encrypted change, or refunds the full budget on `NO_WINNER`. |
| `reclaimEmpty(id)` | Buyer only, after deadline, `Funded`, not closed, zero bids | Refunds the full budget and closes the RFQ with no winner. |
| `getRfq`, `getBid`, `winnerPriceHandle`, `isPriceReadable`, `isBudgetReadable` | Anyone | Public views; the `is*Readable` views read the on-chain ACL directly. |
| `SottoEscrow.getDeposit`, `fundingHandle` | Anyone | Deposit state (`None`, `Pending`, `Funded`, `Unfunded`, `Settled`) and the funding bit handle. |

### What the owner can and cannot do

The owner is the deployer. It has no decryption right, cannot move escrow funds and cannot choose
the winner. `attestFunding`, `close` and `finalizeReveal` are permissionless, so anyone can finish
an auction if the owner disappears. In the live scripts and the demo the owner pays gas to relay
KMS proofs as a convenience. `SottoEscrow` rejects every direct call from anyone except its
`SottoRFQ`.

---

## The Nym layer: hiding the messenger

FHE hides values, but the chain still shows which address bid in which block. Without network
privacy, the bid transaction and the wallet's RPC and relayer sessions share an IP address and a
timestamp, and the bidder is identified without breaking any cryptography. The reference client
in `scripts/nym/` closes that gap for the Node client.

### What the client does

- **Fail-closed transport** (`transport.mjs`). Arms the detector, brings up the smolmix tunnel,
  closes the setup phase, then replaces `globalThis.fetch`: allowlisted HTTPS hosts go to
  `mixFetch`, `data:` URLs go to the real fetch (an SDK feature probe, no network), and every
  other URL throws `ClearnetBlockedError` before any I/O. The four allowlisted hosts are the BSC
  testnet RPC, the Sepolia RPC (the SDK verifies the FHE key against `KMSGeneration` there), the
  Zama relayer and the Zama key bucket. If the mixnet cannot carry a request, the request fails;
  there is no clearnet fallback.
- **Bounded retries** (`createResilientFetch`). Each mixnet attempt is bounded at 40 s and tried
  up to 3 times through `mixFetch` to the same host. JSON-RPC reads and receipt polls are
  idempotent. A raw transaction broadcast is repeated with identical signed bytes; if the node
  answers "already known" or "nonce too low", the wrapper returns `keccak256(rawTx)` as the hash.
  A caller's own abort signal (for example the SDK's 10 s key check) is never overridden.
- **Socket-level bypass detector** (`bypass-detector.mjs`). Subscribes to
  `node:diagnostics_channel` `net.client.socket` before the tunnel exists. Setup endpoints are
  recorded as the only allowed clearnet exceptions; any app-phase direct TCP/TLS connection to
  anything else is a bypass and makes the run fail.
- **Fresh-process supervisor** (`supervise.mjs`). Public tunnel setup sometimes times out before
  the tunnel is ready, and the smolmix WASM cannot be re-initialised in the same process. The
  supervisor retries in a fresh process only when `[nym] TUNNEL_READY` never prints. Once the
  tunnel is ready, a later failure is a real application failure and is never retried.
- **Ranged FHE key fetch** (`fhe-key.mjs`). Fetches the public key and the 4.57 MB CRS over the
  mixnet in 64 KiB ranged chunks, verifies lengths, retries individual chunks and caches the bytes
  on disk (`.cache/nym/`, gitignored, public data). The SDK still verifies the key and CRS digests
  against the on-chain KMS contract on every run.

### Measured evidence

| Claim | Result | Evidence |
|---|---|---|
| Source IP changes through the mixnet | Direct `102.91.4.240`, mixnet exit `89.36.161.169` | `evidence/nym/ip-diff.txt`, `echo-ip.log` |
| Cold FHE key and CRS fetch over the mixnet | Key 33,018 B at +26.8 s; CRS 4,571,368 B in 70 chunks at 911.6 s (4.9 KiB/s); 956.9 s total, then cached | `evidence/nym/fhe-key-cold.log` |
| Latency, 5 runs per cell, direct vs mixnet medians | `rpc-read` 244 to 1,075 ms; `relayer-decrypt` 2,781 to 4,593 ms; `tx-submit` 1,289 to 6,142 ms. 0 bypasses. | `evidence/nym/latency.json`, `latency.md`, ROUTING.md section 5 |
| Encrypt over the mixnet | Publicnode Sepolia aborted the SDK's 10 s key-check POSTs and failed in 41.2 s; `sepolia.drpc.org` passed in 57.3 s with 0 bypasses. drpc is the default Sepolia host. | `evidence/nym/encrypt-probe*.log`, ROUTING.md section 5 |
| Detector catches a planted leak | 5 of 5 offline tests pass, including a deliberate direct RPC socket during the app phase that throws `BypassDetectedError` | `scripts/nym/bypass.test.mjs` |
| Live mixnet smoke test | 1 of 1 pass: viem read, raw fetch to the relayer, refused non-allowlisted host, 0 bypasses, 3 mixnet calls | `evidence/nym/mixnet-test.log` |
| GATE D: complete funded RFQ over the mixnet | RFQ #3: 229 mixnet fetch calls, 13 of 13 checks `[ok]`, 0 bypasses, 0 app sockets, 471.8 s total including the 210 s deadline wait; four parallel encrypts in 80.5 s | `evidence/nym/e2e-rfq.json`, `e2e-rfq.log`, ROUTING.md section 7 |

Recorded Nym runs set `BSC_TESTNET_RPC_URL=https://data-seed-prebsc-1-s1.bnbchain.org:8545`
because `bsc-testnet-rpc.publicnode.com` answered "txpool is full" to transactions that day. The
default stays publicnode, and whichever host is configured is allowlisted automatically.

### Where the mixnet boundary sits

The deployed Next.js app is a browser showcase. It reads chain state through a same-origin
`/api/rpc` route, which is a clearnet passthrough, not the mixnet. The mixnet guarantee is made
and tested by the Node reference client in `scripts/nym/`, which drives the same SDK and
contracts. A browser build that holds the guarantee would need the mixnet WebAssembly client in
the page or a local Nym client. This boundary is stated in [ROUTING.md](ROUTING.md) and
[LIMITATIONS.md](LIMITATIONS.md). Full flow inventory, raw latency samples and limits:
[ROUTING.md](ROUTING.md).

---

## Repository layout

```
contracts/
  SottoRFQ.sol            sealed-bid auction, FHE scoring, funding attestation, reveal, reclaim
  SottoEscrow.sol         vault created by SottoRFQ: deposit, KMS-checked funding bit, atomic settlement
  mocks/                  MockConfidentialUSD, test-only ERC-7984 mock with safe-math semantics
test/                     23 Hardhat tests: FHECounter (3), SottoRFQ (11), SottoEscrow (9)
scripts/
  sotto-testnet.mjs       full live funded auction on BSC testnet (3 to 6 bids)
  spike.mjs               Gate A: FHECounter encrypt, increment, decrypt
  token-spike.mjs         USDCMock mint, shield to cUSDCMock, confidential transfer, decrypt checks
  export-web-abi.mjs      regenerates web/src/lib/abi.ts from Hardhat artifacts
  artifact-size.mjs       runtime bytecode sizes against EIP-170
  nym/                    Nym mixnet reference client, bypass detector, key fetch, latency, GATE D
web/                      Next.js 16 app: /, /buyer, /seller, /observer, /rfq/[id], /api/rpc
evidence/nym/             raw logs and JSON behind every Nym number in ROUTING.md
ROUTING.md                Nym flow inventory, bypass detector, IP diff, latency, key fetch, GATE D, limits
ARCHITECTURE.md           contracts, clients, lifecycle, ACL table
PRIVACY.md                disclosure matrix and every decryption right
THREAT_MODEL.md           adversaries, what each learns, contract attacks and mitigations
SECURITY.md               invariants, design controls, scope, reporting
PROOF.md                  every claim mapped to a test, a live transaction or a saved log
LIMITATIONS.md            what still leaks and what is not solved
STATUS.md                 build log and live evidence
```

---

## Run it

### Requirements

- Node.js >= 22.23.4 and npm >= 10 (built and verified on Node v26.13.0).
- A throwaway BSC testnet key with tBNB for live scripts, and a BSC testnet RPC.
- A browser wallet on BSC testnet (chain 97) for wallet flows.
- Outbound HTTPS and WebSocket to the public Nym mixnet for the Nym scripts. They take minutes,
  not seconds.

### Contracts and tests

```bash
npm install
npm run compile          # hardhat build
npm test                 # 23 passing
npm run build:ts         # root typecheck
npm run lint:ts          # eslint
npm run abi:web          # regenerate web/src/lib/abi.ts after contract changes
npm run artifact-size    # runtime bytecode vs the 24,576 B limit
```

### Web app

```bash
cd web
npm install
npm run dev              # http://localhost:3000
# or
npm run build && npm run start
```

| Variable | Default | Notes |
|---|---|---|
| `NEXT_PUBLIC_RPC_URL` | `https://bsc-testnet-rpc.publicnode.com` | Upstream RPC. Browser reads go through the same-origin `/api/rpc` route, which retries up to 3 times. |
| `RPC_URL` | none | Optional server-only upstream override used by `/api/rpc` (for example a keyed RPC). |
| `NEXT_PUBLIC_SOTTO_RFQ` | `0x11168c4ba99335c0759b386f334cd4cbf471b48f` | `SottoRFQ(cUSDCMock)` on BSC testnet. |
| `NEXT_PUBLIC_SOTTO_ESCROW` | `0xcc71Dc20D89C3f6b2F514B57CE0F53b233b55730` | Escrow created by that `SottoRFQ`. |

The app has no database, no accounts and no custodian: static pages, one dynamic route
(`/rfq/[id]`) and one stateless route handler (`/api/rpc`). `COOP: same-origin` and
`COEP: require-corp` headers are set in `next.config.ts` for the SDK's WASM crypto. More detail:
[web/README.md](web/README.md).

### Live testnet scripts

Copy `.env.example` to `.env` and set:

| Variable | Notes |
|---|---|
| `BSC_TESTNET_RPC_URL` | BSC testnet JSON-RPC. Default `https://bsc-testnet-rpc.publicnode.com`. |
| `BSC_TESTNET_PRIVATE_KEY` | Throwaway testnet key used as owner and deployer. Never a real key. |
| `SEPOLIA_RPC_URL` | Optional, Nym scripts only. Default `https://sepolia.drpc.org` (used for the SDK's `KMSGeneration` key check). |

```bash
npm run sotto-testnet                          # deploy a fresh SottoRFQ(cUSDCMock) and run a 3-bid funded auction
node scripts/sotto-testnet.mjs --sellers 6     # fresh deployment, 6 bids (the cap)
node scripts/sotto-testnet.mjs --reuse 0x11168c4ba99335c0759b386f334cd4cbf471b48f
npm run token-spike                            # USDCMock mint, shield, confidential transfer, decrypt checks
npm run spike                                  # Gate A: FHECounter encrypt, increment, decrypt
node scripts/nym/inspect-rfq.mjs               # read-only inspector: RFQs, deposit states, balances, nonces
```

`sotto-testnet.mjs` creates throwaway buyer and seller wallets in `.sotto-wallets.json`, funds them
with dust tBNB from the deployer, runs the full lifecycle and checks balances, ACLs and live
decryption denials. State files (`.env`, `.sotto-wallets.json`, `.sotto-address`, `.cache/`) are
gitignored.

### Nym mixnet scripts

```bash
# offline, no tunnel needed
node --test scripts/nym/bypass.test.mjs scripts/nym/fhe-key.test.mjs

# live, wrapped in the fresh-process supervisor
node scripts/nym/supervise.mjs -- node --test scripts/nym/mixnet.test.mjs
node scripts/nym/supervise.mjs -- node scripts/nym/echo-ip.mjs
node scripts/nym/supervise.mjs -- node scripts/nym/warm-key.mjs
node scripts/nym/supervise.mjs -- node scripts/nym/latency.mjs --runs 5 --save

# GATE D: complete funded RFQ over the mixnet (the recorded run used the BNB seed RPC)
# PowerShell:
$env:BSC_TESTNET_RPC_URL='https://data-seed-prebsc-1-s1.bnbchain.org:8545'
node scripts/nym/supervise.mjs --attempts 6 --setup-timeout 110 -- scripts/nym/rfq-e2e.mjs --save
```

Notes for reproducing the live mixnet runs:

- `latency.mjs` and `rfq-e2e.mjs` target the deployed `SottoRFQ` `0x11168c4b...b48f` and reuse the
  buyer and seller wallets in `.sotto-wallets.json`, which `npm run sotto-testnet` creates. Run
  that once first, or supply your own wallet file.
- The first `warm-key.mjs` run fetches the FHE public key and CRS over the mixnet and takes about
  16 minutes on the public mixnet (about 8 KiB/s). Later runs reuse `.cache/nym/fhe-key-97.*`.
- Public tunnel setup is flaky: roughly one attempt in two fails with an entry gateway or IPR
  connect timeout. `supervise.mjs` retries only when the tunnel never becomes ready. Once
  `[nym] TUNNEL_READY` prints, a failure is real and is not retried.
- `rfq-e2e.mjs --deadline <seconds>` controls the bid window (default 210 s). `--save` writes
  `evidence/nym/e2e-rfq.json` and `e2e-rfq.log`.
- Set `NYM_TRACE=1` to print every mixnet request and reply, including refused URLs.

---

## Verification and proof

| Check | Result | Evidence |
|---|---|---|
| Contract tests | 23 passing: FHECounter 3, SottoRFQ 11, SottoEscrow 9 | `npm test` |
| HCU estimates | 6-bid `close()` 10,704,256 HCU / depth 2,114,000; settlement 1,334,096 HCU / depth 586,000 | test output, PROOF.md section 1 |
| Type checks | root and web clean | `npm run build:ts`, `npm run web:typecheck` |
| Lint | eslint clean on the Hardhat code | `npm run lint:ts` |
| Web build | `next build` clean: `/`, `/buyer`, `/seller`, `/observer`, `/rfq/[id]`, `/api/rpc` | PROOF.md section 3 |
| Browser check | `/`, `/observer`, `/rfq/1` render live chain data with zero console errors (in-app Chromium against the deployed URL) | PROOF.md section 3 |
| Live auctions | RFQ #0 (3 bids), #1 (6 bids), #3 (3 bids over the mixnet) funded, closed, revealed and settled | PROOF.md section 2, STATUS.md |
| Blindness | ACL views agree and the real relayer returns `NOT_ENTITLED` for owner, losing sellers, buyer on losing bids, and owner on the budget | PROOF.md section 2, PRIVACY.md |
| Nym offline tests | `bypass.test.mjs` 5 of 5, `fhe-key.test.mjs` 2 of 2 | `node --test scripts/nym/bypass.test.mjs scripts/nym/fhe-key.test.mjs` |
| Nym live smoke test | 1 of 1, 0 bypasses, 3 mixnet calls, tunnel setup 31.1 s | `evidence/nym/mixnet-test.log` |
| Nym GATE D | 13 of 13 checks `[ok]`, 229 mixnet calls, 0 bypasses, 471.8 s including the 210 s deadline wait | `evidence/nym/e2e-rfq.json`, `e2e-rfq.log` |

**Not yet proven:** GATE C (a stranger completing buyer, three bids, close and decrypt in under 90
seconds on the deployed app with a real wallet), mainnet deployment, an external audit, and the
browser app routing through the mixnet. The full claim-to-evidence map is [PROOF.md](PROOF.md).

---

## Security model and limits

- **Trust assumptions.** Correct execution relies on Zama's KMS threshold network for public and
  user decryptions, the relayer for input proofs, and the FHEVM coprocessor, the standard FHEVM
  assumptions on BSC testnet.
- **Owner.** No decryption rights, no control over escrow funds or outcomes; convenience only.
  `attestFunding`, `close` and `finalizeReveal` are permissionless.
- **Escrow.** Immutable, created by the RFQ, and every mutating call is `onlyRfq`.
- **Public by design.** Bidder addresses, bid blocks, bid count (up to 6), the funding bit, the
  winner index and winner address, gas and transaction sizes. Sotto hides what was bid, not who
  bid.
- **Budget probing across rounds.** A seller learns one bit per round: whether their price was
  within budget. Repeated auctions from the same buyer can narrow a budget range over time. Rate
  limits or fresh buyer addresses mitigate it; the contract does not prevent it.
- **Sybil bids.** One bid per address per RFQ is enforced; one seller with many wallets is not.
  ERC-8004 identities plus stake are the intended direction.
- **Six bids per RFQ.** The encrypted loop fits the FHEVM HCU limit up to 6 bids. More bids need
  batched or off-chain scoring.
- **Fixed scoring shape.** Score is `wPrice * price + wSpeed * deliveryDays` with a hard budget
  gate. Other criteria need new encrypted inputs.
- **Nym limits.** A global passive adversary that observes both ends of a flow can attempt timing
  correlation. Tunnel setup is clearnet by necessity. Bulk throughput is about 8 KiB/s, which is
  why the CRS is fetched once and cached. The hosted web app does not use the mixnet.
- **Testnet only.** No external audit. Mainnet needs an audit, a production confidential
  settlement asset with a relayer SLA, and seller identity with a bond.

Full threat model: [THREAT_MODEL.md](THREAT_MODEL.md). Invariants and scope:
[SECURITY.md](SECURITY.md). What still leaks: [LIMITATIONS.md](LIMITATIONS.md).

---

## Track fit and judging map

Sotto is submitted to both Zama and Nym with one build; the organisers confirmed in the BNB Hack
Telegram that one project can enter multiple partner tracks.

**Zama**

| What judges look for | Where Sotto answers it |
|---|---|
| Use case | Sealed-bid procurement where a public budget anchors every bid and public losing bids make collusion enforceable. The same contract fits agencies buying on-chain work and agents buying services. See [Why Sotto exists](#why-sotto-exists). |
| Confidentiality design | Encrypted budget, weights and bids; FHE scoring and budget gate; only the funding bit and winner index are public; ACL matrix and live `NOT_ENTITLED` denials. See [PRIVACY.md](PRIVACY.md) and [THREAT_MODEL.md](THREAT_MODEL.md). |
| Functionality on BSC testnet | Deployed `SottoRFQ` and `SottoEscrow`, live funded auctions #0, #1 and #3, cUSDCMock settlement, a working Next.js app with buyer, seller and observer views. See [PROOF.md](PROOF.md). |
| User experience | Sealed chips instead of raw handles, role-aware actions, one-click decrypt for entitled wallets, an observer ledger that needs no wallet, and a live ACL truth table on every RFQ. |
| Mainnet readiness | 23 tests, clean type checks and lint, `next build`, `SECURITY.md`, `THREAT_MODEL.md`, `PRIVACY.md`, `LIMITATIONS.md`, a `LICENSE`, and reproducible scripts. No audit yet; testnet only. |

**Nym**

| Checklist item | Where Sotto answers it |
|---|---|
| Flow inventory with justified clearnet exceptions | ROUTING.md section 2: 15 rows; clearnet only for tunnel setup before the app phase. |
| Source IP with and without the mixnet | `evidence/nym/ip-diff.txt`: direct `102.91.4.240`, mixnet exit `89.36.161.169`. |
| Bypass detection and prevention | `bypass-detector.mjs` on `node:diagnostics_channel`; `bypass.test.mjs` 5 of 5 including a planted leak; 0 bypasses in the live smoke test, latency run and GATE D. |
| Latency for at least 3 real flows, 5 runs, median and p95 | ROUTING.md section 5, `evidence/nym/latency.json` and `latency.md`; encrypt documented separately. |
| End-to-end BNB Chain functionality over the mixnet | GATE D, RFQ #3: 229 mixnet calls, 13 of 13 checks, 0 bypasses. |
| Explicit BNB stack usage | ROUTING.md section 8: BSC testnet, cUSDCMock, USDCMock, BSC JSON-RPC, Zama FHEVM on BSC. |

---

## FAQ

**Why not commit-reveal?** Commit-reveal reveals every bid at the end. That is the leak that
enables price matching and collusion. In Sotto, losing bids are never revealed; the score is
computed without decrypting them.

**Can the owner or the platform see my bid?** No. The owner appears in no ACL. The live runs show
the owner denied on the budget, the winning amount and losing bids, both in ACL views and from the
relayer (`NOT_ENTITLED`).

**How do I know the buyer can pay?** The budget ciphertext is escrowed when the RFQ is created and
the KMS attests one bit before bidding opens. If the buyer is short, the RFQ is marked `Unfunded`
and never opens. The amount is never revealed.

**Is the budget really secret from sellers?** Yes. The budget check is an encrypted comparison
inside `close()`. The only public outputs are the funding bit and the winner index. A seller
learns only whether they won. The budget-probing caveat is in [LIMITATIONS.md](LIMITATIONS.md).

**What happens if nobody bids, or no bid is within budget?** With zero bids, the buyer calls
`reclaimEmpty()` after the deadline and gets the full budget back. If bids exist but none is
within budget, `close()` leaves `NO_WINNER` and `finalizeReveal()` refunds the full budget.

**Why is the cap 6 bids?** The encrypted scoring loop measures 10.7M HCU for 6 bids against the
20M HCU transaction limit. Six is the largest auction that fits in one transaction.

**Why Nym if FHE already hides the bids?** FHE hides values, not metadata. Without the mixnet, a
bid transaction and the wallet's RPC session share an IP and a timestamp, which identifies the
bidder without breaking any cryptography.

**Does the live web app use the mixnet?** No. The hosted app is a browser showcase that reads
chain state through `/api/rpc`. The mixnet guarantee is made and tested by the Node reference
client in `scripts/nym/`; the boundary is stated in [ROUTING.md](ROUTING.md).

---

## License and credits

The repository is licensed under the BSD 3-Clause Clear License in [LICENSE](LICENSE), inherited
from the Zama FHEVM Hardhat template (`zama-ai/fhevm-hardhat-template`).

Built with Zama FHEVM (`@fhevm/solidity`, `@zama-fhe/sdk`), the Nym mixnet
(`@nymproject/mix-fetch`), viem, Hardhat 3 and Next.js. The test mock mirrors the ERC-7984
semantics of OpenZeppelin's confidential contracts. Testnet only; not audited; not financial
advice.
