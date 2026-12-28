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
- **Contracts:** `SottoRFQ` `0x088a1c5d93a06fe43a28dfbf3b845d34e4a842d3` and its embedded escrow
  `0x6cE3f44522c5d0800ce3F209615ffb6Dab9c3dBE` on BSC testnet (chain 97).
- **Run dates:** 2026-12-20, 2026-12-21 and 2026-12-22 (UTC), plus the post-submission seller
  agent run on 2026-12-28 (section 7b).

## Nym rubric map

| Criterion                               | Weight | Where it is answered                                                                                                                                                                                                                                                                                               | Evidence                                                                                                                                                                                                                                                                                        |
| --------------------------------------- | -----: | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Flow coverage and clearnet exceptions   |     30 | Section 2 lists every outbound flow (15 rows); only the 3 tunnel-setup rows are clearnet, before the application phase. Section 1 states the fail-closed allowlist and the 4 allowlisted hosts. Section 3 proves the socket-level bypass detector catches a planted direct leak.                                   | Section 2 table; `scripts/nym/transport.mjs`; `scripts/nym/bypass-detector.mjs`; `bypass.test.mjs` 5 of 5; `fhe-key.test.mjs` 2 of 2.                                                                                                                                                           |
| Routing report                          |     25 | Section 4 source-IP diff; section 5 latency for 3 real flows with and without the mixnet, 5 runs per cell, median and p95; section 6 cold FHE key and CRS fetch; section 7 GATE D; section 10 honest limits.                                                                                                       | `evidence/nym/ip-diff.txt`, `echo-ip.log`; `latency.json`, `latency.md`; `fhe-key-cold.log`; `e2e-rfq.json`, `e2e-rfq.log`.                                                                                                                                                                     |
| BNB Chain functionality over the mixnet |     25 | Section 7 GATE D: a complete funded RFQ on BSC testnet (create, funding bit, attest, 3 sealed bids, close, reveal, atomic settlement, ACL denials) executed over the mixnet. Section 7b (post-submission): a seller agent bids, records buyer feedback on ERC-8004 and withdraws to USDCMock over the same tunnel. | `evidence/nym/e2e-rfq.json`: RFQ #2 on `SottoRFQ` `0x088a1c5d...42d3`, 223 mixnet calls, 13 of 13 checks `[ok]`, 0 bypasses, 7 live `NOT_ENTITLED` denials. `evidence/nym/agent-rfq.json`: RFQ #18, agentId 3469, 299 mixnet calls, 23 of 23 checks, 0 bypasses, 6 live `NOT_ENTITLED` denials. |
| BNB stack usage                         |     20 | Section 8 maps each BNB component and its route: chain 97, `SottoRFQ`, `SottoEscrow`, cUSDCMock and USDCMock, BSC JSON-RPC, Zama FHEVM on BSC testnet with the relayer and Sepolia key check.                                                                                                                      | Section 8 table; deployed addresses at the top of this report; `PROOF.md` section 2.                                                                                                                                                                                                            |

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
     "already imported", the wrapper returns `keccak256(rawTx)` as the hash, because that exact
     transaction is already on the node. A bare "nonce too low" is not treated as success (it only
     proves the nonce was consumed, possibly by another transaction). A caller's own abort signal
     (for example the SDK's 10 s key-check timeout) is never overridden.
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

| #   | Flow                                                                                                                                                        | Where it goes                                               | Route                               | Why this route                                                                                                                                                                                                                                                                                                                                                                                                                          |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- | ----------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Tunnel setup: topology / geo / network refresh                                                                                                              | Nym topology service (HTTPS)                                | **clearnet (setup only)**           | The tunnel cannot exist before it knows which gateways exist. Unavoidable; runs once per process before the app phase.                                                                                                                                                                                                                                                                                                                  |
| 2   | Tunnel setup: entry gateway registration                                                                                                                    | Entry gateway (`wss://<gateway>:9001`)                      | **clearnet WebSocket (setup only)** | The smolmix tunnel is a WebSocket to the entry gateway; all Sphinx packets are framed inside it. This is the mixnet transport itself, not an application leak.                                                                                                                                                                                                                                                                          |
| 3   | Tunnel setup: mixnode / IPR discovery and handshake                                                                                                         | Nym directory / IPR                                         | **clearnet (setup only)**           | Part of `setupMixTunnel`; auto-discovery of ~640 IPR candidates, then one IPR connect handshake.                                                                                                                                                                                                                                                                                                                                        |
| 4   | FHE key URL (`GET /v2/keyurl`)                                                                                                                              | relayer.testnet.zama.org                                    | **mixnet**                          | Tells us which public key and CRS the KMS currently signs with.                                                                                                                                                                                                                                                                                                                                                                         |
| 5   | FHE public key (`GET /PUB-p1/PublicKey/...`, 33,018 B)                                                                                                      | Zama S3 bucket                                              | **mixnet**                          | Needed by the client to encrypt inputs.                                                                                                                                                                                                                                                                                                                                                                                                 |
| 6   | FHE CRS (`GET /PUB-p1/CRS/...`, 4,571,368 B)                                                                                                                | Zama S3 bucket                                              | **mixnet, ranged**                  | Needed to build input proofs. Fetched as 70 ranged requests (`Range: bytes=...`, 64 KiB each, `206 Partial Content`) because one 4.57 MB response stalls in the WASM tunnel buffer; see section 6.                                                                                                                                                                                                                                      |
| 7   | Input encryption + input proof (`sdk.encrypt`)                                                                                                              | relayer.testnet.zama.org                                    | **mixnet**                          | Uploads ciphertexts and gets the KMS-signed input proof. This is the most sensitive flow: the request carries the plaintext values in encrypted form to the relayer, and the metadata would reveal seller identity and timing on clearnet.                                                                                                                                                                                              |
| 8   | FHE key verification before encrypt (`KMSGeneration` key id and materials, CRS id and materials)                                                            | Sepolia RPC (`SEPOLIA_RPC_URL`, default `sepolia.drpc.org`) | **mixnet**                          | The SDK checks the supplied key and CRS digests against the on-chain `KMSGeneration` contract on Sepolia. On clearnet this would tell Sepolia RPC (and anyone watching it) which client is about to encrypt for which chain, at what time.                                                                                                                                                                                              |
| 9   | Contract read (`createRfq`, `getRfq`, `rfqCount`, `getDeposit`, `winnerPriceHandle`, `getBid`, `isPriceReadable`, `isBudgetReadable`, `escrow`, `rfqCount`) | BSC testnet RPC (`BSC_TESTNET_RPC_URL`)                     | **mixnet**                          | Every state read. A clearnet read would link the wallet IP to the RFQ being inspected.                                                                                                                                                                                                                                                                                                                                                  |
| 10  | Contract write (`setOperator`, `createRfq`, `attestFunding`, `submitBid`, `close`, `finalizeReveal`, `mint`, `shield`)                                      | BSC testnet RPC (`BSC_TESTNET_RPC_URL`)                     | **mixnet**                          | Transaction submission and receipt polling. This is the flow that would otherwise tie a bid address to an IP at the exact block.                                                                                                                                                                                                                                                                                                        |
| 11  | Confirming reads done by the SDK during encrypt/decrypt (`eth_call`, `eth_chainId`, nonce, gas, receipts)                                                   | BSC testnet RPC (`BSC_TESTNET_RPC_URL`)                     | **mixnet**                          | The SDK's viem clients are constructed on the mixnet transport, so the SDK's own reads are covered too.                                                                                                                                                                                                                                                                                                                                 |
| 12  | User decryption (`sdk.decryption.decryptValues`, for buyer, winner and owner-denial checks)                                                                 | relayer.testnet.zama.org                                    | **mixnet**                          | Reveals to the relayer, at most, which ciphertext handle a wallet is asking about. Routing it over the mixnet removes the IP-to-handle link.                                                                                                                                                                                                                                                                                            |
| 13  | Public decryption (`sdk.decryption.decryptPublicValues`, funding bit and winner index)                                                                      | relayer.testnet.zama.org                                    | **mixnet**                          | Public results, but still a wallet-linked request on clearnet; goes through the tunnel like everything else.                                                                                                                                                                                                                                                                                                                            |
| 14  | Token operations (`setOperator`, `mint`, `shield`, `balanceOf`)                                                                                             | BSC testnet RPC + relayer                                   | **mixnet**                          | Same RPC/relayer paths as 7 to 13.                                                                                                                                                                                                                                                                                                                                                                                                      |
| 15  | Stalled or failed tunnel request (40 s with no reply, dropped connection, HTTP 408/425/429/500/502/503/504)                                                 | same host as the original request                           | **mixnet, same host**               | `createResilientFetch`: each attempt has a 40 s timeout and is retried up to 3 times through `mixFetch` to the same allowlisted host; there is no clearnet fallback. Reads and receipt polls are idempotent; a duplicate raw transaction broadcast is recognised ("already known" / "already imported") and mapped to its own hash. Scripts additionally retry "txpool is full" / rate-limit rejections, which happen before broadcast. |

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

The tests are offline: the known-fault test opens a direct TCP connection to a loopback server
during the app phase, so no external network is involved.

1. A direct TCP connection opened during the app phase is flagged as a bypass and `assertClean()`
   throws (the known-fault test). The detector handles pending sockets (`connecting` or `pending`)
   and marks an app-phase socket that never resolves as a bypass, fail-closed.
2. No direct connection during the app phase: `assertClean()` passes.
3. Calling `assertClean()` without `enterAppPhase()` throws.
4. The fetch guard refuses plain HTTP and non-allowlisted hosts with `ClearnetBlockedError` before
   any network I/O.
5. `createGuardFetch` (the real app-phase wrapper) rejects a non-allowlisted host, records it in
   `blocked`, never calls the tunnel fetch, and passes a `data:` probe straight to the real fetch.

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

`node scripts/nym/echo-ip.mjs --save` asks two independent echo services for the caller's IP,
first directly, then through the tunnel using the guarded app-phase fetch (which prints
`[nym] TUNNEL_READY`, so the script can be wrapped in `supervise.mjs`). Raw output:
`evidence/nym/echo-ip.log`; summary: `evidence/nym/ip-diff.txt`.

| Service       | Direct                  | Through Nym mixnet         |
| ------------- | ----------------------- | -------------------------- |
| api.ipify.org | `102.91.4.240` (753 ms) | `89.36.161.169` (7,383 ms) |
| ifconfig.me   | `102.91.4.240` (487 ms) | `89.36.161.169` (9,120 ms) |

Direct source IP: `102.91.4.240`. Mixnet exit IP: `89.36.161.169`. **Changed: YES.** Recorded
2026-12-20. The current script also requires HTTP 200 and a valid IP from each service before it
counts a result, and exits nonzero unless every service was compared and the detector stayed
clean. Exit nodes rotate, so a rerun can legitimately show a different exit address.

## 5. Latency: direct vs mixnet

Measured by
`node scripts/nym/latency.mjs --runs 5 --flows rpc-read,relayer-decrypt,tx-submit --save` against
the live deployment on 2026-12-22. Each cell is 5 real calls; median and p95 in milliseconds. Raw
samples: `evidence/nym/latency.json`; log: `evidence/nym/latency-run.log`.

| Flow              | What one call does                                                                                                 | Direct median | Direct p95 | Mixnet median | Mixnet p95 | Ratio (median) |
| ----------------- | ------------------------------------------------------------------------------------------------------------------ | ------------: | ---------: | ------------: | ---------: | -------------: |
| `rpc-read`        | viem `readContract` to `SottoRFQ.getRfq(0)`                                                                        |        245 ms |   1,388 ms |      1,029 ms |  14,569 ms |           4.2x |
| `relayer-decrypt` | `sdk.decryption.decryptPublicValues` for the winner index of RFQ #1 (KMS public decrypt)                           |      3,461 ms |   4,680 ms |      5,131 ms |  14,961 ms |           1.5x |
| `tx-submit`       | `walletClient.sendTransaction`, a 0-value self-transfer from the owner wallet, accepted and mined (receipt polled) |      1,227 ms |   4,816 ms |      1,883 ms |   8,449 ms |           1.5x |

Run details: tunnel setup 11.1 s (first attempt), 32 mixnet fetch calls, detector **CLEAN** (0
app-phase bypasses, 0 blocked requests), RPC
`https://data-seed-prebsc-1-s1.bnbchain.org:8545` (`data-seed-prebsc-1-s1.bnbchain.org`). Raw
samples per cell:

- `rpc-read`: direct `[1388, 270, 239, 245, 233]` ms; mixnet `[14569, 893, 1052, 901, 1029]` ms.
- `relayer-decrypt`: direct `[4680, 2883, 4298, 3461, 2762]` ms; mixnet `[14961, 4707, 4856, 5131, 11105]` ms.
- `tx-submit`: direct `[1471, 1227, 1166, 1198, 4816]` ms; mixnet `[8449, 1844, 1883, 1996, 1861]` ms.

Notes on the numbers:

- With 5 samples, p95 is the largest sample, so read it as the worst case observed, not a stable
  tail estimate. The first mixnet call of each flow pays tunnel warm-up (14.6 s for the first
  `rpc-read`, 15.0 s for the first `relayer-decrypt`, 8.4 s for the first `tx-submit`); later
  calls settle around 0.9 to 1.1 s for a read, 4.7 to 5.1 s for a relayer decrypt and 1.8 to 2.0 s
  for a submit.
- Tunnel setup is paid once per process (11.1 s here; 9 to 44 s across runs) and is reported
  separately; it is not part of any per-call latency.
- `tx-submit` mixes two costs: sending the signed transaction (the `accept` time inside each
  sample, 0.2 to 7.4 s here) and polling for its receipt. Public BSC testnet blocks arrive in
  about 0.75 to 3 s; a slow `accept` is tunnel variance, not block time. Mixnet latency also
  depends on the exit and gateway chosen: the 2026-12-21 run measured a 6.1 s median `tx-submit`
  through a different tunnel, while this run measured 1.9 s.
- Both phases of the run (direct first, then mixnet inside the same process) execute the same
  calls against the same deployed contracts; only the transport differs.

### A fourth flow: `encrypt` (input upload)

`sdk.encrypt` is the fourth flow the harness defines (two `euint64` inputs for `SottoRFQ` as a
seller). Direct, it takes about 4.3 to 4.4 s per call once the key cache is warm (first call in a
fresh process 10.5 to 14.3 s). Through the mixnet it works, but the SDK gives each key-check POST
to Sepolia 10 s, so the choice of Sepolia endpoint matters. `scripts/nym/encrypt-probe.mjs` runs
one direct encrypt as a control, then one traced mixnet encrypt with a wall-clock timeout:

| Probe                                    | Direct control | Mixnet encrypt                                          | Sepolia key-check POSTs                                                        | Result             |
| ---------------------------------------- | -------------- | ------------------------------------------------------- | ------------------------------------------------------------------------------ | ------------------ |
| `encrypt-probe.log` (publicnode Sepolia) | OK in 11.5 s   | ERROR in 41.2 s, `The request took too long to respond` | 4 POSTs, each aborted at 10.0 to 10.1 s                                        | failed             |
| `encrypt-probe-drpc.log` (drpc Sepolia)  | OK in 14.3 s   | **OK in 57.3 s**, two handles                           | 13 POSTs: one aborted at 10.0 s and was retried; 12 answered in 0.77 to 6.42 s | passed, 0 bypasses |

In the passing drpc probe, the 15 fetch calls made during encrypt were 13 `KMSGeneration` POSTs to
`sepolia.drpc.org` and one `POST` plus one `GET` to `relayer.testnet.zama.org/v2/input-proof`; the
detector closed with 0 bypasses. The saved log of the first full latency attempt
(`latency-encrypt-hang.log`) ends after `tx-submit` run 5/5: the first mixnet encrypt sample never
completed and the attempt was abandoned after about 38 minutes of wall clock. That is the same
failure mode as the failed probe, not a key-retrieval problem (the key was served from the disk
cache in both). `sepolia.drpc.org` is therefore the default Sepolia host; publicnode remains
available through `SEPOLIA_RPC_URL`. The 2026-12-20 `diag-tx.log` probe stops at the
`--- sdk.encrypt over mixnet ---` marker without recording a result, so it is not cited as
evidence.

Because the reliable drpc path was found after the latency run, `encrypt` is not in the median/p95
table above: the successful traced run (57.3 s) is reported as a single run. GATE D in section 7
runs four encrypts in parallel through the same drpc path (71.5 s).

## 6. Bulk transfer finding: the 4.57 MB CRS

The Zama client must hold the FHE public key (33,018 B) and the CRS (4,571,368 B) before it can
encrypt. Three probes, all logged under `evidence/nym/`:

- **Single response stalls.** `mixFetch` ignores `Accept-Encoding` and buffers the whole response
  inside the WASM tunnel. A single 4.57 MB GET of the CRS was stopped after more than 280 s; the
  saved `probe-crs.log` ends at the GET line with no completion recorded.
- **Ranged chunks work.** The S3 bucket answers `206 Partial Content` with `accept-ranges: bytes`.
  64 KiB ranged requests returned in 2.7 to 6.3 s each (`probe-ranges.log`).
- **Throughput ceiling.** The tunnel carries about 8 KiB/s for bulk data: a 512 KiB range took
  63.2 s (8.1 KiB/s) and a 1 MiB range took 128.2 s (8.0 KiB/s). Eight 64 KiB ranges in parallel
  gave 7.9 KiB/s, so parallelism does not add bandwidth (single tunnel, one congestion window).
  A tuned-options probe (`disableCoverTraffic`, `disablePoissonTraffic`, 400 reply SURBs, 1 MiB
  TCP buffer) did not complete: the saved `probe-throughput.log` shows an IPR connect timeout, a
  later `tunnel ready`, and then ends without a key URL result, so no improvement was measured.
  The default options are kept.

Design consequence: `scripts/nym/fhe-key.mjs` fetches the key URL, public key and CRS through the
guarded fetch (allowlist, trace, detector) as sequential ranged chunks, retries the key URL and
individual chunks, verifies the total length, and caches the verified bytes on disk
(`.cache/nym/fhe-key-97.{json,pub,crs}`, gitignored, public data). The Zama SDK then checks the
key id and SHAKE256 digests against the on-chain KMS contract before using them, so the cache is
not trusted on its own.

Cold fetch of the key and CRS over the mixnet (`evidence/nym/fhe-key-cold.log`):

| Step                                          |      Bytes |                                                Time |
| --------------------------------------------- | ---------: | --------------------------------------------------: |
| Key URL (`GET /v2/keyurl`)                    | small JSON |                                              12.5 s |
| Public key, one response                      |     33,018 |                                              26.8 s |
| CRS, 70 ranged chunks of 64 KiB               |  4,571,368 |                                 911.6 s (4.9 KiB/s) |
| Whole cold run, tunnel setup to cache written |  4,604,386 | 956.9 s (about 16 minutes; about 5 KiB/s effective) |

The cache (`.cache/nym/fhe-key-97.{json,pub,crs}`) is reused on every later run, so the
latency and GATE D runs in sections 5 and 7 pay only the on-chain verification of the cached
key, not this transfer.

## 7. GATE D: a complete RFQ over the mixnet

`node scripts/nym/rfq-e2e.mjs --save` runs one full funded sealed-bid RFQ end to end through the
tunnel: buyer funds and posts an encrypted budget, KMS attests the funding bit, three sellers submit
sealed bids, the deadline passes, `close()` scores all bids in FHE, KMS public-decrypts the winner
index, `finalizeReveal()` pays the winner and refunds encrypted change, and the script checks the
ACL plus seven live decryption denials (owner, losing seller A and losing seller B reading the
winning price; buyer, owner and winner reading a losing bid; owner reading the budget) over the
mixnet. Raw log and data: `evidence/nym/e2e-rfq.log`, `evidence/nym/e2e-rfq.json`, trace in
`evidence/nym/e2e-rfq-run.log`.

**Result: PASS.** Run of 2026-12-22 starting 06:33:07 UTC on RFQ #2 of the hardened deployment
(`0x088a1c5d...42d3`): tunnel setup on the first attempt, FHE key served from the disk cache that
was filled over the mixnet, BSC RPC `https://data-seed-prebsc-1-s1.bnbchain.org:8545`, Sepolia
`https://sepolia.drpc.org`. **223 mixnet fetch calls**, **13 of 13 checks `[ok]`**, **bypass
detector CLEAN** (0 app-phase bypasses, 0 app sockets, 5 sockets observed, setup endpoints
`87.106.222.6:9001` and `92.39.63.14:443`), 508.4 s total including the 210 s bid window.

| Step                                                                                         | Tx                  | Gas / result                                                       |
| -------------------------------------------------------------------------------------------- | ------------------- | ------------------------------------------------------------------ |
| Buyer `createRfq` (encrypted budget 1,000 cUSDCMock, weights 60/40; escrow pulls the budget) | `0x2a1ab014...3836` | 1,263,900; RFQ #2, budget handle == escrow amount handle           |
| KMS public-decrypts the funding bit                                                          | n/a                 | `true`, 4.6 s                                                      |
| Owner `attestFunding`                                                                        | `0x6da47b80...925b` | 398,497                                                            |
| Seller A `submitBid` (950, 20 d)                                                             | `0x9bed486d...cdf5` | 705,161                                                            |
| Seller B `submitBid` (980, 5 d)                                                              | `0xd6720f6a...2e2e` | 690,567                                                            |
| Seller C `submitBid` (900, 30 d)                                                             | `0x1d6994ef...80f2` | 693,105                                                            |
| Owner `close()`: scores A 57,800, B 59,000, C 55,200                                         | `0xcb32bc60...9946` | 1,046,558                                                          |
| KMS public-decrypts the winner index only                                                    | n/a                 | index 2 (seller C)                                                 |
| Owner `finalizeReveal()`: pays the winner, refunds encrypted change                          | `0x6428f6ca...f90f` | 1,216,722; deposit state 4 (Settled), `RfqRevealed` + `WinnerPaid` |

Verified over the mixnet after settlement: buyer confidential balance 5,000 to 4,100 (paid 900),
winner 160,900 to 161,800 (received 900), losing seller A balance handle `0x0`. ACL view: winning
price readable by buyer and winner (ALLOW), and denied (DENY) for owner, losing seller A, losing
seller B, buyer on a losing bid, owner on a losing bid, and owner on the budget. Live relayer user
decryptions: buyer and winner read 900; all seven denials came back `NOT_ENTITLED`. A denial only
counts if the relayer's error code is exactly `NOT_ENTITLED`; timeouts and transport errors fail
the check.

Where the 508.4 s went: tunnel and client setup, 71.5 s for the four parallel `sdk.encrypt` calls
(buyer budget + weights, three seller bids), 13.6 s for `createRfq`, 4.6 s to public-decrypt the
funding bit, 10.4 / 21.8 / 29.7 s between the three bids, 121.8 s of explicit deadline wait after
the last bid (the RFQ ran a 210 s bid window), 7.2 s for `close()`, 20.4 s to public-decrypt the
winner index, 56.9 s for `finalizeReveal()`, and 62.5 s for the ACL reads, two allowed user decrypts
and seven denials.

Notes for the reader:

- The key cache made key retrieval free here; the cold fetch of the same key and CRS over the
  mixnet took 16 minutes once (section 6) and every later run reuses it. The SDK still verifies
  the cached key against `KMSGeneration` over the mixnet on each run.
- The first GATE D attempt (on the earlier deployment) attested funding on chain and then died
  after 2 minutes inside one viem request that the public mixnet left unanswered. That run exposed
  the stall and led to `createResilientFetch` in section 1 (40 s bounded attempts, 3 tries,
  duplicate-broadcast detection). This run needed no retries.
- The run recorded `blocked non-allowlisted requests: 3`: the Nym client's own background node-set
  refresh calls to `validator.nymtech.net` (`/api/v1/nym-nodes/rewarded-set`,
  `/api/v2/unstable/nym-nodes/skimmed/mixnodes/active?page=0`,
  `/api/v2/unstable/nym-nodes/skimmed/entry-gateways?page=0`). The fail-closed guard threw
  `ClearnetBlockedError` before any I/O; the detector stayed clean and all 13 checks passed. The
  trace logs each refused URL and `e2e-rfq.json` stores them.

## 7b. Post-submission: seller agent over the mixnet (RFQ #18, 2026-12-28)

`scripts/agent/agent-rfq-mixnet.mjs` adds a seller-agent demo on top of the same fail-closed
transport. It does not change the deployed contracts or the submitted flows. The agent was
registered once beforehand with the direct-RPC CLI (`register` and `setAgentURI`, agentId 3469);
the demo run reused that identity, read it back over the tunnel, and recorded the buyer's feedback
over the tunnel.

Command (equivalent to `npm run agent:demo`):

```powershell
node scripts/nym/supervise.mjs --attempts 8 --setup-timeout 150 -- node scripts/agent/agent-rfq-mixnet.mjs --deadline 600 --save
```

Raw output: `evidence/nym/agent-rfq.log` and `agent-rfq.json`. Start `2026-12-28T20:54:46Z`,
supervisor completion `2026-12-28T21:10:42Z` (log elapsed 955.4 s).

**Result: PASS.** RFQ #18 on `SottoRFQ` `0x088a1c5d...42d3`: 3 sealed bids, the agent wins index 2
at 797 cUSDC / 18 days; buyer 1,506 to 709 cUSDCMock; agent 0 to 797 cUSDCMock then withdraws 797 to
public USDCMock; buyer records ERC-8004 feedback value 100 (deal count 0 to 1). **299 mixnet fetch
calls**, **23 of 23 checks passed**, **bypass detector CLEAN** (0 app-phase bypasses, 0 app sockets,
5 sockets observed, setup endpoints `185.191.239.112:9001` and `92.39.63.14:443`), 9 non-allowlisted
`validator.nymtech.net` requests refused by the guard before I/O. Tunnel setup took 9.8 s on the
first attempt of this supervised run; the FHE key came from the disk cache.

Where the 955.4 s went: 3 buyer/rival encrypts 116.9 s; `createRfq` at +184.5 s; funding decrypt
and `attestFunding` at +201.1 s; seller A and B bids by +210.7 s; the agent watch, price, encrypt
and `submitBid` took 59.2 s and landed at +269.8 s (block 151178047); the 600 s deadline wait ran to
about +780 s; `close` at +788.5 s; KMS winner-index decrypt and `finalizeReveal` at +817.1 s; ACL
reads and six live denials by +857.6 s; buyer feedback at +883.3 s; `setOperator` and unwrap
confirmed at +945.4 s; detector summary at +955.4 s.

What the tunnel carried: all BSC RPC reads and writes, the Zama relayer encrypt/decrypt calls, the
Sepolia key verification and the FHE key cache check. The agent's pricing ran locally and no cost
model input was sent anywhere. The ERC-8004 identity reads and buyer `giveFeedback` write ran over
the same BSC RPC host; `register` and `setAgentURI` were the earlier one-time direct-RPC setup.
Token operator approval and unwrap also went through the tunnel.

Privacy result over the mixnet: winning price readable by buyer and agent only; live
`NOT_ENTITLED` denials for seller A, seller B and owner on the winning price, for the agent on
losing bid index 0, and for buyer and owner on the agent's cUSDCMock balance handle. ERC-8004
public data is the agentId, registration file, deal count (0 to 1) and rating 100 with tags
`sotto-rfq` / `won`; the feedback JSON carries no price or amount. Withdrawing 797 cUSDCMock to
public USDCMock makes that amount public by design.

Implementation finding fixed for this run: `withMixnetChain` now takes viem client/provider objects
(with `.request`) for `network` and `keyVerification.chain.network`. Passing URL strings let the
Zama SDK build its own viem clients with viem's default 10 s timeout and retries, so encrypt over a
slow mixnet tunnel failed after about 40 s. Passing the mixnet-backed clients keeps every SDK RPC
read on the long-timeout tunnel transport.

Limits: this is a single passing run, not a reliability benchmark. Earlier attempts on the same day
failed during public tunnel setup with IPR handshake timeouts (handled by fresh-process supervisor
retries), and earlier code versions failed during encrypt; those failed runs are not evidence. The
agent has no delivery or fulfilment step, prices from its own stated assumptions (an 18-day example
cost model) because the buyer's weights and budget are encrypted, and the ERC-8004 adapter is a
stub where the buyer wallet, not the agent, records feedback.

## 8. BNB stack usage

| BNB / BSC component                                         | How Sotto uses it                                                                                                                                                                                    | Route                                                                                 |
| ----------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| BNB Smart Chain testnet (chain 97)                          | All protocol state: `SottoRFQ`, `SottoEscrow`, RFQs, bids, settlement.                                                                                                                               | Every read and write over the mixnet (rows 9 to 11, 14).                              |
| cUSDCMock (`0xbD875FBC...e78`, ERC-7984 confidential token) | The settlement asset. The buyer's budget is shielded, pulled into escrow as the same ciphertext the auction compares against, and the winner is paid plus encrypted change refunded.                 | `mint`, `shield`, `setOperator`, `createRfq`, `finalizeReveal` signs over the mixnet. |
| USDCMock (`0xF468c93b...4DC`)                               | Public faucet token behind cUSDCMock; `mint` then `shield`.                                                                                                                                          | Mixnet.                                                                               |
| BSC testnet JSON-RPC                                        | Transport for viem clients and the FHE SDK's chain reads.                                                                                                                                            | Mixnet, allowlisted per host.                                                         |
| Zama FHEVM on BSC testnet                                   | FHE scoring, budget gate, argmin and ACLs execute on BSC testnet contracts; the Zama relayer and KMS serve input proofs and decryptions, and the key is verified against `KMSGeneration` on Sepolia. | Relayer, S3 and Sepolia RPC all over the mixnet (rows 4 to 8, 12, 13).                |

The chain itself is public, as on any EVM chain. What BSC observers see in Sotto is a list of
contracts, ciphertext handles and two public bits per RFQ (the funding bit and the winner index).
What they do not see is any losing price, the budget, or the weights; and with the mixnet client
they also do not see which IP address submitted which bid.

## 9. Reproduce

```powershell
cd sotto-spike
node --test scripts/nym/bypass.test.mjs          # detector + guard tests, 5 of 5, offline
node --test scripts/nym/fhe-key.test.mjs         # ranged key + CRS assembly tests, 2 of 2, offline
node scripts/nym/supervise.mjs -- node scripts/nym/echo-ip.mjs --save    # writes evidence/nym/ip-diff.txt
node scripts/nym/supervise.mjs -- node scripts/nym/warm-key.mjs   # fetch key + CRS over the mixnet, warm disk cache
node scripts/nym/supervise.mjs -- node --test scripts/nym/mixnet.test.mjs   # live tunnel smoke test
node scripts/nym/supervise.mjs -- node scripts/nym/latency.mjs --runs 5 --flows rpc-read,relayer-decrypt,tx-submit --save
node scripts/nym/supervise.mjs -- node scripts/nym/rfq-e2e.mjs --save            # GATE D, evidence/nym/e2e-rfq.{log,json}
node --test scripts/agent/cost-model.test.mjs                                 # 6 offline agent pricing tests
node scripts/agent/sotto-agent.mjs price                                      # example private model quote
node scripts/nym/supervise.mjs --attempts 8 --setup-timeout 150 -- node scripts/agent/agent-rfq-mixnet.mjs --deadline 600 --save   # section 7b, evidence/nym/agent-rfq.{log,json}
```

`echo-ip.mjs --save` writes `evidence/nym/ip-diff.txt` only; redirect stdout to `echo-ip.log` if you
want the raw lines as well. `supervise.mjs` retries the script in a fresh process only when the
tunnel never becomes ready (see section 1). For the latency and GATE D runs recorded here,
`BSC_TESTNET_RPC_URL` was set to `https://data-seed-prebsc-1-s1.bnbchain.org:8545`; the default is
`https://bsc-testnet-rpc.publicnode.com`, and the configured host is allowlisted automatically.
The section 7b agent run used that default `bsc-testnet-rpc.publicnode.com` and the same cached key
at `.cache/nym/fhe-key-97`; `npm run agent:demo` runs the same command.

## 10. Limits and honest caveats

- **Latency.** In the recorded 2026-12-22 run, a mixnet read had a median of 1.0 s (worst 14.6 s on
  the first call), a relayer decrypt 5.1 s (worst 15.0 s) and a transaction submission 1.9 s
  (worst 8.4 s), against 0.25 s, 3.5 s and 1.2 s direct (section 5). The 2026-12-21 run on a
  different tunnel measured a 6.1 s median submission (worst 20.0 s). Sotto's buyer and seller
  flows are interactive forms, so seconds per step is usable; a latency-sensitive trading use case
  would not be.
- **Tunnel setup.** 9 to 44 s when it succeeds, once per process. Entry-gateway selection and IPR
  discovery dominate it, and on the public mixnet a setup attempt sometimes fails with an IPR
  connect timeout before the tunnel is ready (observed roughly one attempt in two on 2026-12-20).
  `scripts/nym/supervise.mjs` handles that by retrying the whole script in a fresh process; there
  is no in-process retry because the WASM tunnel cannot be re-initialised after teardown.
- **Public RPC limits.** Public BSC testnet RPCs rate-limit and cap their txpools. During the
  recorded runs `bsc-testnet-rpc.publicnode.com` answered `txpool is full` to transactions and
  occasionally failed fetches, so writes and the recorded latency / GATE D runs used the BNB Chain
  seed node `data-seed-prebsc-1-s1.bnbchain.org:8545`. That seed node itself had a brief DNS outage
  on 2026-12-22 (one GATE D setup attempt and the first RFQ #0 finalize were affected; both were
  retried or resumed). A production deployment should use a dedicated RPC endpoint.
- **Bulk data.** About 5 KiB/s effective (8 KiB/s ceiling). Fine for key material fetched once
  (16 minutes cold, then cached); not suitable for large payloads. Input ciphertexts and proofs are
  small.
- **Encrypt over the public mixnet needs a responsive Sepolia endpoint.** The SDK gives each
  `KMSGeneration` key-check POST 10 s. Through the mixnet, `ethereum-sepolia-rpc.publicnode.com`
  exceeded that in one probe (four POSTs aborted at 10 s), while `sepolia.drpc.org` completed
  encrypt in 57.3 s (13 POSTs: one aborted at 10.0 s and was retried, 12 answered in 0.77 to
  6.42 s; section 5). A different exit node can change the picture; the endpoint is configurable
  and allowlisted either way.
- **Refused non-allowlisted calls.** The fail-closed guard throws `ClearnetBlockedError` for any
  host outside the four-host allowlist or any non-HTTPS request, before I/O. The passing GATE D
  run recorded 3 such refusals: the Nym client's own background node-set refresh to
  `validator.nymtech.net`. They never became sockets, the detector stayed clean, and the run
  passed. The trace (`NYM_TRACE=1`) and `e2e-rfq.json` record each refused URL.
- **Abort is not cancellation.** `mixFetch`'s abort signal rejects the promise, but the tunnel
  request keeps going and the reply may still arrive later.
- **Process exit.** The Node build of the tunnel keeps a handle alive after disconnect; scripts
  call `disconnectMixTunnel()` and then `process.exit()`.
- **Hosted web demo.** The browser page uses server-side `/api/rpc` and `/api/sepolia`; it does
  not route through the mixnet (section 2).
- **Single process, single tunnel.** `@nymproject/mix-tunnel` is a singleton; one tunnel per
  process.
- **Seller agent demo (post-submission, section 7b).** One passing run, not a reliability
  benchmark. Before it, public tunnel setup failed repeatedly with IPR handshake timeouts, and
  earlier code versions failed during encrypt until the Zama SDK was given mixnet-backed viem
  clients with the long-timeout transport (section 7b). The agent demo has no delivery or
  fulfilment step, prices from its own assumptions because the buyer's budget and weights are
  encrypted, and relies on a buyer wallet for ERC-8004 feedback (self-feedback is rejected).
  Registration of agentId 3469 was a one-time direct-RPC setup; the mixnet demo reused it.
- **Testnet only.** BSC testnet RPC, Zama testnet relayer/KMS, testnet cUSDC.
