# Sotto routing report: every byte through the Nym mixnet

Sotto is a sealed-bid procurement protocol on BNB Smart Chain testnet. FHE hides the numbers
(the buyer's budget, the scoring weights, every bid that is not the winning one). Nym hides the
messenger: without it, a bid transaction and the wallet's RPC session share an IP address and a
timestamp, and the "anonymous" bidder is identified without breaking any cryptography.

This report enumerates every outbound flow the Sotto client makes, states how each one is routed,
proves with a socket-level detector that nothing takes the clearnet in the application phase, and
measures what the mixnet costs.

- **Mixnet client:** Node reference client in `scripts/nym/` on `@nymproject/mix-fetch@3.1.2`
  (smolmix tunnel, `node` build), viem 2.55.19, `@zama-fhe/sdk@3.9.2`.
- **Contracts:** `SottoRFQ` `0x11168c4ba99335c0759b386f334cd4cbf471b48f` and its embedded escrow
  `0xcc71Dc20D89C3f6b2F514B57CE0F53b233b55730` on BSC testnet (chain 97).
- **Run dates:** 2026-12-20 and 2026-12-21 (UTC).

## 1. The transport rule

`scripts/nym/transport.mjs` is the only network entry point for the reference client:

1. `startBypassDetector()` arms a `node:diagnostics_channel` subscriber on `net.client.socket`
   **before** the tunnel exists (so the tunnel's own setup connections are observed and recorded
   as the setup set).
2. `setupMixTunnel()` brings the smolmix tunnel up: it discovers network topology, picks an entry
   gateway and connects to it over a single WebSocket, then auto-discovers a mixnode/IPR set and
   connects to an IPR. On the public mixnet a gateway or IPR connect sometimes times out before the
   tunnel is ready, and the smolmix WASM cannot be re-initialised inside the same process
   (`disconnectMixTunnel()` leaves it unusable until restart). `scripts/nym/supervise.mjs` therefore
   starts the whole script in a fresh process and retries only when the ready marker never prints.
   Once the marker is seen, a later failure is a real application failure and is never retried.
3. `detector.enterAppPhase()` closes the setup phase. From this instant any new direct TCP/TLS
   socket to an endpoint outside the setup set is a **BYPASS**.
4. `globalThis.fetch` is replaced with a fail-closed wrapper:
   - allowlisted HTTPS hosts go to `mixFetch(...)`, i.e. through the mixnet;
   - `data:` URLs pass through to the real fetch (SDK feature probe, no network);
   - every other URL throws `ClearnetBlockedError` before any I/O.
   Each mixnet attempt is bounded at 40 s and retried up to 3 times by `createResilientFetch`
   (same allowlist, still only `mixFetch`; the first live GATE D run lost 2 minutes to one
   viem request that the public mixnet left unanswered after its transaction had already been
   mined). Repeated JSON-RPC reads and receipt polls are idempotent. A raw transaction broadcast
   is repeated with the identical signed bytes; if the node then answers "already known" or
   "nonce too low", the wrapper returns `keccak256(rawTx)` as the hash, because the transaction
   is already on the node. A caller's own abort signal (for example the SDK's 10 s key-check
   timeout) is never overridden.
5. `app.transport(url)` returns `viem`'s `http(url, { fetchFn: resilient, timeout: 150_000,
   retryCount: 0 })`, so every JSON-RPC call, receipt poll and log read rides the tunnel.

Because the wrapper owns `globalThis.fetch`, libraries that fetch internally (the Zama SDK relayer
client for input proofs and decryptions) are routed through the mixnet without patching the SDK.
The detector is the independent second check: it watches real TCP sockets, not intentions.

Allowlisted hosts for the Sotto client:

- `bsc-testnet-rpc.publicnode.com` (BNB Smart Chain testnet JSON-RPC, default for the host chain)
- `sepolia.drpc.org` (Sepolia JSON-RPC: the FHE SDK verifies the relayer's key and CRS against the
  `KMSGeneration` contract, which lives on Sepolia even when the host chain is BSC)
- `relayer.testnet.zama.org` (Zama relayer: key URLs, input proofs, user/public decryption)
- `zama-mpc-testnet-public-efd88e2b.s3.eu-west-1.amazonaws.com` (FHE public key and CRS objects)

Two hosts are configurable and allowlisted automatically when changed: the BSC RPC host comes from
`BSC_TESTNET_RPC_URL` (the recorded runs use `https://data-seed-prebsc-1-s1.bnbchain.org:8545`,
see sections 5 and 10) and the Sepolia host comes from `SEPOLIA_RPC_URL`. The default Sepolia host
was changed from `ethereum-sepolia-rpc.publicnode.com` to `sepolia.drpc.org` after a traced probe
showed the SDK's 10 s key-verification POSTs to publicnode aborting through the mixnet, while drpc
answered in about 0.8 to 2.1 s (`evidence/nym/encrypt-probe.log` and `encrypt-probe-drpc.log`).

The allowlist is an explicit fail-closed list, not a bypass: a request to any of these hosts still
goes through `mixFetch`. If the mixnet cannot carry a request, the request fails; it never falls
back to a direct socket.

## 2. Flow inventory

| # | Flow | Where it goes | Route | Why this route |
|---|------|---------------|-------|----------------|
| 1 | Tunnel setup: topology / geo / network refresh | Nym topology service (HTTPS) | **clearnet (setup only)** | The tunnel cannot exist before it knows which gateways exist. Unavoidable; runs once per process before the app phase. |
| 2 | Tunnel setup: entry gateway registration | Entry gateway (`wss://<gateway>:9001`) | **clearnet WebSocket (setup only)** | The smolmix tunnel is a WebSocket to the entry gateway; all Sphinx packets are framed inside it. This is the mixnet transport itself, not an application leak. |
| 3 | Tunnel setup: mixnode / IPR discovery and handshake | Nym directory / IPR | **clearnet (setup only)** | Part of `setupMixTunnel`; auto-discovery of ~640 IPR candidates, then one IPR connect handshake. |
| 4 | FHE key URL (`GET /v2/keyurl`) | relayer.testnet.zama.org | **mixnet** | Tells us which public key and CRS the KMS currently signs with. |
| 5 | FHE public key (`GET /PUB-p1/PublicKey/...`, 33,018 B) | Zama S3 bucket | **mixnet** | Needed by the client to encrypt inputs. |
| 6 | FHE CRS (`GET /PUB-p1/CRS/...`, 4,571,368 B) | Zama S3 bucket | **mixnet, ranged** | Needed to build input proofs. Fetched as 70 ranged requests (`Range: bytes=...`, 64 KiB each, `206 Partial Content`) because one 4.57 MB response stalls in the WASM tunnel buffer; see section 6. |
| 7 | Input encryption + input proof (`sdk.encrypt`) | relayer.testnet.zama.org | **mixnet** | Uploads ciphertexts and gets the KMS-signed input proof. This is the most sensitive flow: the request carries the plaintext values in encrypted form to the relayer, and the metadata would reveal seller identity and timing on clearnet. |
| 8 | FHE key verification before encrypt (`KMSGeneration` key id and materials, CRS id and materials) | Sepolia RPC (`SEPOLIA_RPC_URL`, default `sepolia.drpc.org`) | **mixnet** | The SDK checks the supplied key and CRS digests against the on-chain `KMSGeneration` contract on Sepolia. On clearnet this would tell Sepolia RPC (and anyone watching it) which client is about to encrypt for which chain, at what time. |
| 9 | Contract read (`createRfq`, `getRfq`, `rfqCount`, `getDeposit`, `winnerPriceHandle`, `getBid`, `isPriceReadable`, `isBudgetReadable`, `escrow`, `rfqCount`) | BSC testnet RPC (`BSC_TESTNET_RPC_URL`) | **mixnet** | Every state read. A clearnet read would link the wallet IP to the RFQ being inspected. |
| 10 | Contract write (`setOperator`, `createRfq`, `attestFunding`, `submitBid`, `close`, `finalizeReveal`, `mint`, `shield`) | BSC testnet RPC (`BSC_TESTNET_RPC_URL`) | **mixnet** | Transaction submission and receipt polling. This is the flow that would otherwise tie a bid address to an IP at the exact block. |
| 11 | Confirming reads done by the SDK during encrypt/decrypt (`eth_call`, `eth_chainId`, nonce, gas, receipts) | BSC testnet RPC (`BSC_TESTNET_RPC_URL`) | **mixnet** | The SDK's viem clients are constructed on the mixnet transport, so the SDK's own reads are covered too. |
| 12 | User decryption (`sdk.decryption.decryptValues`, for buyer, winner and owner-denial checks) | relayer.testnet.zama.org | **mixnet** | Reveals to the relayer, at most, which ciphertext handle a wallet is asking about. Routing it over the mixnet removes the IP-to-handle link. |
| 13 | Public decryption (`sdk.decryption.decryptPublicValues`, funding bit and winner index) | relayer.testnet.zama.org | **mixnet** | Public results, but still a wallet-linked request on clearnet; goes through the tunnel like everything else. |
| 14 | Token operations (`setOperator`, `mint`, `shield`, `balanceOf`) | BSC testnet RPC + relayer | **mixnet** | Same RPC/relayer paths as 7 to 13. |
| 15 | Stalled or failed tunnel request (40 s with no reply, dropped connection, HTTP 408/425/429/500/502/503/504, or a "txpool is full" rejection) | same host as the original request | **mixnet, same host** | `createResilientFetch`: each attempt has a 40 s timeout and is retried up to 3 times through `mixFetch` to the same allowlisted host; there is no clearnet fallback. Reads and receipt polls are idempotent; a duplicate raw transaction broadcast is recognised ("already known" / "nonce too low") and mapped to its own hash. Scripts additionally retry "txpool is full" / rate-limit rejections, which happen before broadcast. |

No application flow goes direct. The only clearnet sockets in the entire run are rows 1 to 3, before
the app phase begins.

### Hosted web app note

The Next.js deployment at `https://sotto-eight-iota.vercel.app` is a browser showcase: the browser
has no mixnet transport, so it reads chain state through a same-origin `/api/rpc` passthrough that
the server calls directly. That is a deployment choice for the demo, stated plainly here: the
mixnet guarantee is made and tested by the Node reference client in `scripts/nym/`, which is the
client used for every number in this report and for GATE D. A browser build that holds the
guarantee would need the mixnet WebAssembly client in the page (or a local Nym client with a local
gateway) and is listed under limits.

## 3. Bypass detector

`scripts/nym/bypass-detector.mjs` subscribes to `net.client.socket`, a diagnostics channel Node
publishes for every outbound TCP connection made via `http`/`https`/undici (which is what the
WASM tunnel's WebSocket and every fetch use).

- **Setup phase** (before `enterAppPhase()`): every endpoint observed is added to `setupEndpoints`.
  These are the declared clearnet exceptions.
- **App phase**: a connection whose `remoteAddress:remotePort` is in the setup set is recorded as
  `tunnel-infrastructure` (the entry gateway WebSocket and its keep-alive). Any other endpoint is
  flagged `bypass: true`.
- `assertClean()` throws `BypassDetectedError` if any app-phase bypass was recorded, or if the
  detector was never switched to the app phase. `app.close()` calls it, so a leaking run fails
  instead of printing a warning.

### Proven on a deliberate leak

The detector is tested against a planted fault, not just against clean runs
(`node --test scripts/nym/bypass.test.mjs`, 5 of 5 passing):

1. A direct RPC connection opened during the app phase is flagged as a bypass and `assertClean()`
   throws (the known-fault test).
2. No direct connection during the app phase: `assertClean()` passes.
3. Calling `assertClean()` without `enterAppPhase()` throws.
4. The fetch guard refuses plain HTTP and non-allowlisted hosts with `ClearnetBlockedError` before
   any network I/O.
5. A non-allowlisted global `fetch` is recorded in `blocked` by the app-phase wrapper and rejected.

The live tests (`mixnet.test.mjs`, `latency.mjs`, `rfq-e2e.mjs`) run the detector across a real
tunnel and assert zero app-phase bypasses.

### Blind spots

Stated so nobody has to discover them:

- **Keep-alive setup sockets.** If the tunnel's setup client keeps a socket open to an endpoint that
  was contacted during setup, reusing it later would be classified as tunnel infrastructure.
  Reuse would still be to the same setup endpoint, not a new clearnet host.
- **UDP/QUIC.** `net.client.socket` covers TCP/TLS. A future code path opening a `dgram` socket (or
  an HTTP/3 client) would not appear in this channel. Sotto opens no UDP sockets in the reference
  client; the smolmix tunnel is a WebSocket over TCP.
- **OS-level DNS.** The detector sees addresses and ports after resolution; it does not see the
  resolver query itself. DNS is how the OS finds the RPC/relayer/S3/mixnet hosts.
- **Worker threads.** Each worker thread has its own diagnostics channel; a dependency that opens
  sockets from a worker would need its own subscription. The reference client runs on the main
  thread.
- **Native modules.** Addons that open sockets outside Node's net stack would not be observed.

## 4. Source-IP diff

`node scripts/nym/echo-ip.mjs` asks two independent echo services for the caller's IP, first
directly, then through the tunnel. Raw output: `evidence/nym/echo-ip.log`; summary:
`evidence/nym/ip-diff.txt`.

| Service | Direct | Through Nym mixnet |
|---|---|---|
| api.ipify.org | `102.91.4.240` (753 ms) | `89.36.161.169` (7,383 ms) |
| ifconfig.me | `102.91.4.240` (487 ms) | `89.36.161.169` (9,120 ms) |

Direct source IP: `102.91.4.240`. Mixnet exit IP: `89.36.161.169`. **Changed: YES.** Earlier runs of
the same probe exited from different Nym exit addresses (`91.226.227.27`, `193.200.238.106`),
which is the expected behaviour of a mixnet with rotating exits.

## 5. Latency: direct vs mixnet

Measured by `node scripts/nym/latency.mjs --runs 5 --save` against the live deployment. Each cell
is 5 real calls; median and p95 in milliseconds. Raw samples: `evidence/nym/latency.json`.

| Flow | What one call does | Direct median | Direct p95 | Mixnet median | Mixnet p95 | Ratio (median) |
|---|---|---:|---:|---:|---:|---:|
| `rpc-read` | viem `readContract` to `SottoRFQ.getRfq(0)` | 244 ms | 1,097 ms | 1,075 ms | 11,346 ms | 4.4x |
| `relayer-decrypt` | `sdk.decryption.decryptPublicValues` for the winner index of RFQ #1 (KMS public decrypt) | 2,781 ms | 4,481 ms | 4,593 ms | 10,692 ms | 1.7x |
| `tx-submit` | `walletClient.sendTransaction`, a 0-value self-transfer from the owner wallet, accepted and mined (receipt polled) | 1,289 ms | 5,570 ms | 6,142 ms | 20,013 ms | 4.8x |

Run details: tunnel setup 9.6 s (first attempt), 38 mixnet fetch calls, detector **CLEAN** (0
app-phase bypasses, 0 blocked non-allowlisted requests), RPC
`https://data-seed-prebsc-1-s1.bnbchain.org:8545`. Raw samples per cell:

- `rpc-read`: direct `[1097, 277, 244, 235, 226]` ms; mixnet `[11346, 607, 816, 1241, 1075]` ms.
- `relayer-decrypt`: direct `[4481, 2774, 2801, 2781, 2777]` ms; mixnet `[10692, 4255, 4593, 4670, 4514]` ms.
- `tx-submit`: direct `[5570, 1286, 1282, 5293, 1289]` ms; mixnet `[2613, 6142, 15778, 20013, 3658]` ms.

Notes on the numbers:

- With 5 samples, p95 is the largest sample, so read it as the worst case observed, not a stable
  tail estimate. The first mixnet call of each flow pays tunnel warm-up (11.3 s for the first
  `rpc-read`); later calls settle around 0.6 to 1.2 s for a read and 4.3 to 4.7 s for a relayer
  decrypt.
- Tunnel setup is paid once per process (9.6 s here, 9 to 44 s when observed on 2026-12-20) and
  is reported separately; it is not part of any per-call latency.
- `tx-submit` mixes two costs: sending the signed transaction (the `accept` time inside each
  sample, 0.8 to 15.2 s) and polling for its receipt. Public BSC testnet blocks arrive in about
  0.75 to 3 s; a slow `accept` is tunnel variance, not block time.
- Both phases of the run (direct first, then mixnet inside the same process) execute the same
  calls against the same deployed contracts; only the transport differs.

### A fourth flow: `encrypt` (input upload)

`sdk.encrypt` is the fourth flow the harness defines (two `euint64` inputs for `SottoRFQ` as a
seller). Direct, it takes about 4.3 to 4.4 s per call once the key cache is warm (first call in a
fresh process 10.5 to 14.3 s). Through the mixnet it works, but the SDK gives each key-check POST
to Sepolia 10 s, so the choice of Sepolia endpoint matters. `scripts/nym/encrypt-probe.mjs` runs
one direct encrypt as a control, then one traced mixnet encrypt with a wall-clock timeout:

| Probe | Direct control | Mixnet encrypt | Sepolia key-check POSTs | Result |
|---|---|---|---|---|
| `encrypt-probe.log` (publicnode Sepolia) | OK in 11.5 s | ERROR in 41.2 s, `The request took too long to respond` | 4 POSTs, each aborted at 10.0 to 10.1 s | failed |
| `encrypt-probe-drpc.log` (drpc Sepolia) | OK in 14.3 s | **OK in 57.3 s**, two handles | 13 POSTs, 0.8 to 2.1 s each | passed, 0 bypasses |
| `diag-tx.log` (2026-12-20, publicnode Sepolia) | n/a | **OK in 58.4 s** | 13 reads plus input proof | passed, 0 bypasses |

In the passing drpc probe, the 15 fetch calls made during encrypt were 13 `KMSGeneration` POSTs to
`sepolia.drpc.org` and one `POST` plus one `GET` to `relayer.testnet.zama.org/v2/input-proof`; the
detector closed with 0 bypasses. The 38-minute stall recorded in `latency-encrypt-hang.log` was
the first encrypt sample of a full latency run on the publicnode Sepolia path; it is the same
failure mode as the failed probe, not a key-retrieval problem (the key was served from the disk
cache in both). `sepolia.drpc.org` is therefore the default Sepolia host; publicnode remains
available through `SEPOLIA_RPC_URL`.

Because the reliable drpc path was found after the latency run, `encrypt` is not in the median/p95
table above: the two successful traced runs (57.3 s and 58.4 s) are reported as single runs. GATE D
in section 7 runs four encrypts in parallel through the same drpc path.

## 6. Bulk transfer finding: the 4.57 MB CRS

The Zama client must hold the FHE public key (33,018 B) and the CRS (4,571,368 B) before it can
encrypt. Three probes, all logged under `evidence/nym/`:

- **Single response stalls.** `mixFetch` ignores `Accept-Encoding` and buffers the whole response
  inside the WASM tunnel. A single 4.57 MB GET of the CRS did not complete in more than 280 s
  (`probe-crs.log`).
- **Ranged chunks work.** The S3 bucket answers `206 Partial Content` with `accept-ranges: bytes`.
  64 KiB ranged requests returned in 2.7 to 6.3 s each (`probe-ranges.log`).
- **Throughput ceiling.** The tunnel carries about 8 KiB/s for bulk data: a 512 KiB range took
  63.2 s (8.1 KiB/s) and a 1 MiB range took 128.2 s (8.0 KiB/s). Eight 64 KiB ranges in parallel
  gave 7.9 KiB/s, so parallelism does not add bandwidth (single tunnel, one congestion window).
  A tuned-options run (`disableCoverTraffic`, `disablePoissonTraffic`, 400 reply SURBs, 1 MiB TCP
  buffer) aborted during the first key URL request with `operation timed out` from the tunnel
  (`probe-throughput.log`), so no improvement was measured. The default options are kept.

Design consequence: `scripts/nym/fhe-key.mjs` fetches the key URL, public key and CRS through
`mixFetch` as sequential ranged chunks, verifies the total length, retries individual chunks, and
caches the verified bytes on disk (`.cache/nym/fhe-key-97.{json,pub,crs}`, gitignored, public
data). The Zama SDK then checks the key id and SHAKE256 digests against the on-chain KMS contract
before using them, so the cache is not trusted on its own.

Cold fetch of the key and CRS over the mixnet (`evidence/nym/fhe-key-cold.log`):

| Step | Bytes | Time |
|---|---:|---:|
| Key URL (`GET /v2/keyurl`) | small JSON | 12.5 s |
| Public key, one response | 33,018 | 26.8 s |
| CRS, 70 ranged chunks of 64 KiB | 4,571,368 | 911.6 s (4.9 KiB/s) |
| Whole cold run, tunnel setup to cache written | 4,604,386 | 956.9 s (about 16 minutes) |

The cache (`.cache/nym/fhe-key-97.{json,pub,crs}`) is reused on every later run, so the
latency and GATE D runs in sections 5 and 7 pay only the on-chain verification of the cached
key, not this transfer.

## 7. GATE D: a complete RFQ over the mixnet

`node scripts/nym/rfq-e2e.mjs --save` runs one full funded sealed-bid RFQ end to end through the
tunnel: buyer funds and posts an encrypted budget, KMS attests the funding bit, three sellers submit
sealed bids, the deadline passes, `close()` scores all bids in FHE, KMS public-decrypts the winner
index, `finalizeReveal()` pays the winner and refunds encrypted change, and the script checks the
ACL plus six live decryption denials (owner reading the winning price, losing seller reading it,
buyer and owner reading a losing bid, winner reading a losing bid, owner reading the budget) over
the mixnet. Raw log and data: `evidence/nym/e2e-rfq.log`, `evidence/nym/e2e-rfq.json`.

**Result: PASS.** Run of 2026-12-21 starting 07:16:05 UTC (`evidence/nym/e2e-rfq.json`,
`evidence/nym/e2e-rfq.log`): tunnel setup 15.2 s on the first attempt, FHE key served from the
disk cache that was filled over the mixnet, BSC RPC `https://data-seed-prebsc-1-s1.bnbchain.org:8545`,
Sepolia `https://sepolia.drpc.org`. **229 mixnet fetch calls**, **13 of 13 checks `[ok]`**,
**bypass detector CLEAN** (0 app-phase bypasses, 0 app sockets, 6 sockets observed, setup endpoints
`185.100.84.193:9001` and `92.39.63.14:443`), 471.8 s total including the 210 s deadline wait.

| Step | Tx | Gas / result |
|---|---|---|
| Buyer `createRfq` (encrypted budget 1,000 cUSDCMock, weights 60/40; escrow pulls the budget) | `0x860ae028...4af8` | 1,145,962; RFQ #3, budget handle == escrow amount handle |
| KMS public-decrypts the funding bit | n/a | `true`, 4.4 s |
| Owner `attestFunding` | `0xd6cff46e...8b29` | 398,463 |
| Seller A `submitBid` (950, 20 d) | `0x8e97ede2...c522` | 479,268 |
| Seller B `submitBid` (980, 5 d) | `0x4b357b21...6948` | 464,738 |
| Seller C `submitBid` (900, 30 d) | `0x652231e8...3899` | 467,260 |
| Owner `close()`: scores A 57,800, B 59,000, C 55,200 | `0xc128d4b8...f2f3` | 919,867 |
| KMS public-decrypts the winner index only | n/a | index 2 (seller C) |
| Owner `finalizeReveal()`: pays the winner, refunds encrypted change | `0xb8826772...2592` | 1,216,724; deposit state 4 (Settled), `RfqRevealed` + `WinnerPaid` |

Verified over the mixnet after settlement: buyer confidential balance 4,000 to 3,100 (paid 900),
winner 80,000 to 80,900 (received 900), losing seller A balance handle `0x0`. ACL view: winning
price readable by buyer and winner (ALLOW), and denied (DENY) for owner, losing seller, buyer on a
losing bid, owner on a losing bid, and owner on the budget. Live relayer user decryptions: buyer
and winner read 900; all six denials came back `NOT_ENTITLED`.

Where the 471.8 s went: 15.2 s tunnel setup, 80.5 s for the four parallel `sdk.encrypt` calls
(buyer budget + weights, three seller bids), 14.1 s for `createRfq`, 4.4 s to public-decrypt the
funding bit, 13.5 / 7.7 / 9.3 s between the three bids, 210 s waiting for the deadline, 6.5 s for
`close()`, 7.5 s to public-decrypt the winner index, 14.0 s for `finalizeReveal()`, and 68.4 s
for the ACL reads, two allowed user decrypts and six denials. The active (non-waiting) work is
261.8 s.

Notes for the reader:

- The key cache made key retrieval free here; the cold fetch of the same key and CRS over the
  mixnet took 16 minutes once (section 6) and every later run reuses it. The SDK still verifies
  the cached key against `KMSGeneration` over the mixnet on each run.
- The first GATE D attempt (RFQ #2, `createRfq` tx `0x56e72458...0781`) created and attested a
  funded RFQ on chain, then died after 2 minutes inside one viem request that the public mixnet
  left unanswered. That run exposed the stall and led to `createResilientFetch` in section 1
  (40 s bounded attempts, 3 tries, duplicate-broadcast detection). RFQ #2 remains on chain:
  funded, deadline passed, 0 bids, reclaimable by its buyer.
- The run log records `blocked non-allowlisted requests: 3`. Those are three calls from an
  optional path in the client stack that the fail-closed guard refused with
  `ClearnetBlockedError` before any network I/O. The run counted them but did not save their
  URLs; the detector stayed clean (0 bypasses, 0 app sockets) and all 13 checks passed. A
  separate probe of the SDK's user decryption path, one allowed call and one denied call
  (`evidence/nym/decrypt-blocked-probe.log`), recorded 0 refused requests.
  `createResilientFetch` never retries a refused call, and `rfq-e2e.mjs` now logs each refused
  URL to the trace and writes it to `e2e-rfq.json` for future runs.

## 8. BNB stack usage

| BNB / BSC component | How Sotto uses it | Route |
|---|---|---|
| BNB Smart Chain testnet (chain 97) | All protocol state: `SottoRFQ`, `SottoEscrow`, RFQs, bids, settlement. | Every read and write over the mixnet (rows 9 to 11, 14). |
| cUSDCMock (`0xbD875FBC...e78`, ERC-7984 confidential token) | The settlement asset. The buyer's budget is shielded, pulled into escrow as the same ciphertext the auction compares against, and the winner is paid plus encrypted change refunded. | `mint`, `shield`, `setOperator`, `createRfq`, `finalizeReveal` signs over the mixnet. |
| USDCMock (`0xF468c93b...4DC`) | Public faucet token behind cUSDCMock; `mint` then `shield`. | Mixnet. |
| BSC testnet JSON-RPC | Transport for viem clients and the FHE SDK's chain reads. | Mixnet, allowlisted per host. |
| Zama FHEVM on BSC testnet | FHE scoring, budget gate, argmin and ACLs execute on BSC testnet contracts; the Zama relayer and KMS serve input proofs and decryptions, and the key is verified against `KMSGeneration` on Sepolia. | Relayer, S3 and Sepolia RPC all over the mixnet (rows 4 to 8, 12, 13). |

The chain itself is public, as on any EVM chain. What BSC observers see in Sotto is a list of
contracts, ciphertext handles and two public bits per RFQ (the funding bit and the winner index).
What they do not see is any losing price, the budget, or the weights; and with the mixnet client
they also do not see which IP address submitted which bid.

## 9. Reproduce

```powershell
cd sotto-spike
node --test scripts/nym/bypass.test.mjs          # detector unit tests, 5 of 5
node --test scripts/nym/fhe-key.test.mjs         # ranged key + CRS assembly tests, 2 of 2 (offline)
node scripts/nym/supervise.mjs -- node scripts/nym/echo-ip.mjs    # writes evidence/nym/ip-diff.txt + echo-ip.log
node scripts/nym/supervise.mjs -- node scripts/nym/warm-key.mjs   # fetch key + CRS over the mixnet, warm disk cache
node scripts/nym/supervise.mjs -- node --test scripts/nym/mixnet.test.mjs   # live tunnel smoke test
node scripts/nym/supervise.mjs -- node scripts/nym/latency.mjs --runs 5 --save   # evidence/nym/latency.json + latency.md
node scripts/nym/supervise.mjs -- node scripts/nym/rfq-e2e.mjs --save            # GATE D, evidence/nym/e2e-rfq.{log,json}
```

`supervise.mjs` retries the script in a fresh process only when the tunnel never becomes ready
(see section 1). For the latency and GATE D runs recorded here, `BSC_TESTNET_RPC_URL` was set to
`https://data-seed-prebsc-1-s1.bnbchain.org:8545`; the default is
`https://bsc-testnet-rpc.publicnode.com`, and the configured host is allowlisted automatically.

## 10. Limits and honest caveats

- **Latency.** In the recorded run, a mixnet read had a median of 1.1 s (worst 11.3 s on the first
  call), a relayer decrypt 4.6 s (worst 10.7 s) and a transaction submission 6.1 s (worst 20.0 s),
  against 0.24 s, 2.8 s and 1.3 s direct (section 5). Sotto's buyer and seller flows are
  interactive forms, so seconds per step is usable; a latency-sensitive trading use case would
  not be.
- **Tunnel setup.** 9 to 44 s when it succeeds, once per process. Entry-gateway selection and IPR
  discovery dominate it, and on the public mixnet a setup attempt sometimes fails with an IPR
  connect timeout before the tunnel is ready (observed roughly one attempt in two on 2026-12-20).
  `scripts/nym/supervise.mjs` handles that by retrying the whole script in a fresh process; there
  is no in-process retry because the WASM tunnel cannot be re-initialised after teardown.
- **Public RPC limits.** Public BSC testnet RPCs rate-limit and cap their txpools. During the
  recorded runs `bsc-testnet-rpc.publicnode.com` answered `txpool is full` to transactions and
  occasionally failed fetches, so writes and the recorded latency / GATE D runs used the BNB Chain
  seed node `data-seed-prebsc-1-s1.bnbchain.org:8545`. A production deployment should use a
  dedicated RPC endpoint.
- **Bulk data.** About 8 KiB/s. Fine for key material fetched once (16 minutes cold, then cached);
  not suitable for large payloads. Input ciphertexts and proofs are small.
- **Encrypt over the public mixnet needs a responsive Sepolia endpoint.** The SDK gives each
  `KMSGeneration` key-check POST 10 s. Through the mixnet, `ethereum-sepolia-rpc.publicnode.com`
  exceeded that in one probe (four POSTs aborted at 10 s), while `sepolia.drpc.org` answered in
  0.8 to 2.1 s and encrypt completed in 57.3 s (section 5). A different exit node can change the
  picture; the endpoint is configurable and allowlisted either way.
- **Refused non-allowlisted calls.** The fail-closed guard throws `ClearnetBlockedError` for any
  host outside the four-host allowlist or any non-HTTPS request, before I/O. The passing GATE D
  run recorded 3 such refusals (their URLs were not saved in that run); they never became sockets
  and did not affect any check. Since then the trace (`NYM_TRACE=1`) and `e2e-rfq.json` record
  each refused URL.
- **Abort is not cancellation.** `mixFetch`'s abort signal rejects the promise, but the tunnel
  request keeps going and the reply may still arrive later.
- **Process exit.** The Node build of the tunnel keeps a handle alive after disconnect; scripts
  call `disconnectMixTunnel()` and then `process.exit()`.
- **Hosted web demo.** The browser page uses server-side `/api/rpc`; it does not route through the
  mixnet (section 2).
- **Single process, single tunnel.** `@nymproject/mix-tunnel` is a singleton; one tunnel per
  process.
- **Testnet only.** BSC testnet RPC, Zama testnet relayer/KMS, testnet cUSDC.
