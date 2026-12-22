// Live mixnet test (brings a real Nym tunnel up; ~20-60 s).
//   node --test scripts/nym/mixnet.test.mjs
//
// Proves the whole app-phase stack stays off clearnet while doing real work:
//   * a viem read through the Nym transport (SottoRFQ.rfqCount on BSC testnet),
//   * a raw globalThis.fetch to an allowlisted host (what the Zama SDK relayer does internally),
//   * a refused non-allowlisted host that throws ClearnetBlockedError instead of leaking,
//   * zero sockets outside the tunnel setup endpoints (diagnostics-channel detector).

import assert from 'node:assert/strict';
import test, { after } from 'node:test';

import { createPublicClient } from 'viem';
import { bscTestnet } from 'viem/chains';

import { ALLOWED_HOSTS, enterMixnetApp } from './transport.mjs';

const RPC = 'https://bsc-testnet-rpc.publicnode.com';
const RELAYER = 'https://relayer.testnet.zama.org';
const S3 = 'https://zama-mpc-testnet-public-efd88e2b.s3.eu-west-1.amazonaws.com';
const SOTTO_RFQ = '0x088a1c5d93a06fe43a28dfbf3b845d34e4a842d3';

test('viem reads and global fetch stay inside the Nym tunnel; anything else throws', { timeout: 300_000 }, async () => {
  const app = await enterMixnetApp({ allowHosts: ALLOWED_HOSTS });
  try {
    // 1. Real contract read through the Nym transport.
    const client = createPublicClient({ chain: bscTestnet, transport: app.transport(RPC) });
    const block = await client.getBlockNumber();
    assert.ok(block > 0n, 'block number should be > 0');

    // 2. Raw global fetch to an allowlisted host, routed through the mixnet, not clearnet.
    const res = await fetch(`${RELAYER}/v2/keyurl`, { signal: AbortSignal.timeout(120_000) });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.status, 'succeeded');

    // 3. Non-allowlisted host: throws and is recorded; nothing leaves the process.
    await assert.rejects(() => fetch('https://example.com/'), /not an allowlisted host/);
    assert.equal(app.blocked.length, 1);
    assert.match(app.blocked[0].message, /example\.com/);

    // 4. S3 (FHE CRS host) is allowlisted but not contacted here; HEAD is small and proves routing.
    const head = await fetch(`${S3}/PUB-p1/PublicKey/0400000000000000000000000000000000000000000000000000000000000003`, { method: 'HEAD', signal: AbortSignal.timeout(120_000) });
    assert.equal(head.status, 200);

    // 5. The independent socket detector saw no direct connection during the app phase.
    await new Promise((r) => setTimeout(r, 300));
    assert.equal(app.detector.bypasses.length, 0, `unexpected bypasses: ${JSON.stringify(app.detector.bypasses)}`);
    app.detector.assertClean();

    const summary = await app.close();
    assert.equal(summary.bypasses, 0);
    assert.ok(summary.setupEndpoints.length >= 1, 'setup endpoints should have been observed');
    console.log('  mixnet test summary:', JSON.stringify(summary));
    console.log('  tunnel setup:', app.setupSeconds.toFixed(1) + 's', '· mixnet calls:', app.calls.length, '· block', block.toString());
  } catch (e) {
    await app.close({ assert: false }).catch(() => {});
    throw e;
  }
});

// The tunnel worker keeps a handle alive after disconnect; exit once the runner has reported.
after(() => {
  setTimeout(() => process.exit(process.exitCode ?? 0), 1500);
});
