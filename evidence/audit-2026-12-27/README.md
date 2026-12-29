# Pre-submission internal review evidence (2026-12-27)

Strict internal review run before posting the submission thread. Findings, accepted risks and fixes
are in [AUDIT.md](../../../AUDIT.md) section "Pre-submission swarm review (2026-12-27)". This folder
holds the raw command outputs for the web hardening checks.

## Deployment

- Vercel production deployment `dpl_5nZwxdmCwxytu2gyY28Pfhkz5Dsm` (`readyState: READY`), aliased to
  https://sotto-eight-iota.vercel.app. Output: `vercel-deploy.txt`.
- Superseded deployment: `dpl_7UrFg3RUmrYxwmto3jZjfdiU6sXD` (the mobile layout fix).

## Checks

- `local-hardening-check.txt`: 21 of 21 checks passed against `next start` on the rebuilt web app:
  - GET `/` returns the security headers (`X-Frame-Options: DENY`, CSP `frame-ancestors 'none'`,
    `Referrer-Policy`, `Permissions-Policy`, COOP, COEP, `nosniff`), no `X-Powered-By`, and renders
    the app shell.
  - `/api/rpc` returns `0x61` for `eth_chainId`; `/api/sepolia` returns `0xaa36a7`.
  - Disallowed methods return 403, batches return 400, `eth_getProof` and `eth_getBlockReceipts` are
    not on the allowlist, wide or non-hex `eth_getLogs` filters return 400, a small hex range returns 200.
  - Declared 40 KiB bodies and chunked streams over 32 KiB return 413 (the chunked request never
    completes uploading).
  - Rotating spoofed `x-forwarded-for` / `x-real-ip` headers on a direct server hit the shared
    bucket at request 142 (limit 150 plus one request used for page fetch during startup); a
    request carrying Vercel platform headers for a different IP gets a fresh bucket.
- `prod-verify-after.txt`: 18 of 18 summary checks passed against the live alias after deployment.
  All seven pages return 200 with the new headers and no `X-Powered-By`; 20 of 20 referenced
  chunks load (the CSS chunk is still `40aq0rmm1lcb0.css`, 43,413 B, with `attr(data-label)` twice,
  `#070708` nine times and no `backdrop-filter`); 19 JS chunks scanned (1,012,238 B) contain 0
  `PRIVATE_KEY` strings, 0 JWT-shaped strings, 0 `sourceMappingURL` strings, 0 references to the
  pre-fix chunk `1038fxnr7jv57.js`, and 0 hits for any local env secret value. Both `.map` probes
  return 403 with a 1-byte body. Live proxy checks match the local results: `eth_chainId` 0x61,
  `eth_sendRawTransaction` and `eth_getProof` 403, wide `eth_getLogs` 400, 40 KiB body 413, Sepolia
  `eth_chainId` 0xaa36a7, Sepolia disallowed method 403.

## Notes

- During an earlier probe of the pre-hardening deployment, Vercel Attack Challenge Mode returned
  403 challenge responses after 20 rapid requests to non-cookie immutable asset paths. The challenge
  cleared before the post-deploy run above; no challenge responses appear in
  `prod-verify-after.txt`.
- The review found no private key, OIDC token, provider key or server-only RPC configuration in
  `web/src`, `web/.next`, tracked files, `web/.vercel` or any of the 792 objects reachable in git
  history (0 dangling objects). Env files remain untracked and ignored.
- Contract source was not edited during this review, so the compiled artifacts still match the
  deployed runtime bytecode after masking immutable slots (17,714 B and 7,062 B; 0 differences
  outside immutables).
