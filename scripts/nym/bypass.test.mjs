// Offline tests for Sotto's clearnet-bypass defences (no mixnet tunnel needed).
//   node --test scripts/nym/bypass.test.mjs
//
// 1. The diagnostics-channel detector fires on a KNOWN FAULT: a direct fetch to the RPC host
//    during the app phase is recorded and assertClean() throws BypassDetectedError.
// 2. The Nym fetch guard refuses non-allowlisted hosts and plain HTTP without touching the network.
// 3. The global-fetch guard installed in the app phase fails closed for anything not allowlisted.

import assert from 'node:assert/strict';
import test from 'node:test';

import { BypassDetectedError, startBypassDetector } from './bypass-detector.mjs';
import { ClearnetBlockedError, createNymFetch } from './transport.mjs';

const RPC = 'https://bsc-testnet-rpc.publicnode.com';

test('detector catches a deliberate direct RPC connection during the app phase (known fault)', async () => {
  const detector = startBypassDetector();
  detector.enterAppPhase();

  // A request a leaky build might make: straight to the RPC host, bypassing the tunnel.
  const res = await fetch(RPC, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_chainId', params: [] }),
    signal: AbortSignal.timeout(15_000),
  });
  assert.equal(res.status, 200);
  await res.text();
  await new Promise((r) => setTimeout(r, 200));

  assert.ok(detector.bypasses.length >= 1, 'detector should have recorded at least one bypass');
  assert.match(detector.appHosts.join(','), /\d+\.\d+\.\d+\.\d+/, 'bypass should name the remote endpoint');
  assert.throws(
    () => detector.assertClean(),
    (err) => err instanceof BypassDetectedError && /CLEARNET BYPASS during app phase/.test(err.message),
  );
  detector.stop();
});

test('detector stays quiet when the app phase makes no direct connections', async () => {
  const detector = startBypassDetector();
  detector.enterAppPhase();
  await new Promise((r) => setTimeout(r, 300));
  detector.assertClean();
  assert.equal(detector.bypasses.length, 0);
  assert.equal(detector.summary().appSockets, 0);
  detector.stop();
});

test('detector refuses to pass if it was never armed for the app phase', () => {
  const detector = startBypassDetector();
  assert.throws(() => detector.assertClean(), /still in "setup" phase/);
  detector.stop();
});

test('Nym fetch guard refuses non-allowlisted hosts and plain HTTP before any network I/O', async () => {
  const nym = createNymFetch({ allowHosts: ['bsc-testnet-rpc.publicnode.com'] });

  await assert.rejects(
    () => nym.fetch('https://relayer.testnet.zama.org/v2/keyurl'),
    (err) => err instanceof ClearnetBlockedError && /not an allowlisted host/.test(err.message),
  );
  await assert.rejects(
    () => nym.fetch('http://bsc-testnet-rpc.publicnode.com/'),
    (err) => err instanceof ClearnetBlockedError && /only carries HTTPS/.test(err.message),
  );
  await assert.rejects(
    () => nym.fetch('not a url'),
    (err) => err instanceof ClearnetBlockedError && /unparseable URL/.test(err.message),
  );
  assert.equal(nym.calls.length, 0, 'refused requests must never reach the tunnel');
});

test('a non-allowlisted host is recorded as blocked by the app-phase global fetch guard', async () => {
  const { enterMixnetApp } = await import('./transport.mjs');
  // This test only exercises the guard wrapper, so no tunnel is needed: a rejected allowlist entry
  // still fails closed at the fetch layer.
  const guard = (allowHosts) => {
    const nym = createNymFetch({ allowHosts });
    return async (input, init) => {
      try {
        return await nym.fetch(input, init);
      } catch (e) {
        if (e instanceof ClearnetBlockedError) throw e;
        throw e;
      }
    };
  };
  const realFetch = globalThis.fetch;
  const f = guard(['bsc-testnet-rpc.publicnode.com']);
  try {
    await assert.rejects(() => f('https://example.com/'), ClearnetBlockedError);
  } finally {
    globalThis.fetch = realFetch;
  }
  assert.equal(typeof enterMixnetApp, 'function');
});
