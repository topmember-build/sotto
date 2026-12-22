// Offline tests for Sotto's clearnet-bypass defences (no mixnet tunnel, no external network).
//   node --test scripts/nym/bypass.test.mjs
//
// 1. The diagnostics-channel detector fires on a KNOWN FAULT: a direct TCP connection to a
//    loopback server during the app phase is recorded and assertClean() throws BypassDetectedError.
// 2. The Nym fetch guard refuses non-allowlisted hosts and plain HTTP without touching the network.
// 3. The app-phase global fetch guard (createGuardFetch) fails closed for anything not allowlisted,
//    records the refused URL, and passes data: probes straight to the real fetch.

import assert from 'node:assert/strict';
import net from 'node:net';
import test from 'node:test';

import { BypassDetectedError, startBypassDetector } from './bypass-detector.mjs';
import { ClearnetBlockedError, createGuardFetch, createNymFetch } from './transport.mjs';

const ALLOW = ['bsc-testnet-rpc.publicnode.com'];

test('detector catches a deliberate direct connection during the app phase (known fault)', async () => {
  // A local loopback server stands in for a clearnet RPC host: any direct TCP connection counts.
  const sockets = new Set();
  const server = net.createServer((socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
    socket.end('HTTP/1.1 200 OK\r\ncontent-length: 2\r\nconnection: close\r\n\r\nok');
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();

  const detector = startBypassDetector();
  detector.enterAppPhase();
  try {
    // A request a leaky build might make: straight to an RPC host, bypassing the tunnel.
    const res = await fetch(`http://127.0.0.1:${port}/`, { signal: AbortSignal.timeout(5_000) });
    assert.equal(res.status, 200);
    await res.text();
    await new Promise((r) => setTimeout(r, 200));

    assert.ok(detector.bypasses.length >= 1, 'detector should have recorded at least one bypass');
    assert.match(detector.appHosts.join(','), /127\.0\.0\.1/, 'bypass should name the remote endpoint');
    assert.throws(
      () => detector.assertClean(),
      (err) => err instanceof BypassDetectedError && /CLEARNET BYPASS during app phase/.test(err.message),
    );
  } finally {
    detector.stop();
    for (const socket of sockets) socket.destroy();
    await new Promise((resolve) => server.close(resolve));
  }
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
  const nym = createNymFetch({ allowHosts: ALLOW });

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

test('the app-phase global fetch guard fails closed and records the refused URL', async () => {
  const nym = createNymFetch({ allowHosts: ALLOW });
  let realFetchCalls = 0;
  const realFetch = async () => {
    realFetchCalls += 1;
    return new Response('probe-ok', { status: 200 });
  };
  const { guardFetch, blocked } = createGuardFetch({ fetchFn: nym.fetch, realFetch, trace: false });

  // A non-allowlisted host throws before any I/O and is recorded as blocked.
  await assert.rejects(() => guardFetch('https://example.com/'), ClearnetBlockedError);
  assert.equal(blocked.length, 1);
  assert.match(blocked[0].url, /example\.com/);
  assert.match(blocked[0].message, /not an allowlisted host/);
  assert.equal(nym.calls.length, 0, 'the refused host never reached the tunnel fetch');

  // A data: URL is the SDK's capability probe: passed to the real fetch, not recorded.
  const probe = await guardFetch('data:application/octet-stream;base64,AAAA');
  assert.equal(await probe.text(), 'probe-ok');
  assert.equal(realFetchCalls, 1);
  assert.equal(blocked.length, 1);
});
