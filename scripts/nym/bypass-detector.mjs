// Clearnet-bypass detector for Node (diagnostics_channel).
//
// Subscribes to `net.client.socket` BEFORE the Nym tunnel is created, so every outbound TCP/TLS
// connection opened by Node's http/https/undici stack is observed. The detector has two phases:
//
//   setup : the mixnet tunnel itself contacts its topology service, DoH resolver and entry gateway
//           (or its key-verification RPC). The endpoints it reaches are recorded as the setup set.
//   app   : everything Sotto does after the tunnel is ready. No new direct socket to an endpoint
//           outside the setup set may open. Mixnet traffic rides the tunnel's existing WebSocket
//           to the entry gateway.
//
// A connection during `app` to any other endpoint is a BYPASS. The detector records it, invokes
// `onBypass`, and `assertClean()` throws, so a leaking build fails its test.
//
// Known blind spots (documented in ROUTING.md): keep-alive sockets opened during setup, UDP/QUIC,
// OS-level DNS, and worker threads (each thread has its own diagnostics channel).

import diagnostics from 'node:diagnostics_channel';

export class BypassDetectedError extends Error {
  constructor(bypasses) {
    const list = bypasses.map((b) => `${b.endpoint ?? b.host ?? '?'} (+${(b.at / 1000).toFixed(2)}s)`).join(', ');
    super(`CLEARNET BYPASS during app phase: ${list}`);
    this.name = 'BypassDetectedError';
    this.bypasses = bypasses;
  }
}

function endpointOf(socket) {
  const host = socket?.remoteAddress ?? null;
  const port = socket?.remotePort ?? null;
  if (!host) return null;
  return port ? `${host}:${port}` : host;
}

/**
 * Start recording outbound sockets. Call this once, before `setupMixTunnel()`.
 *
 * @param {{ onBypass?: (event: {endpoint: string|null, host: string|null, at: number}) => void, phase?: 'setup'|'app' }} [opts]
 */
export function startBypassDetector(opts = {}) {
  const startedAt = Date.now();
  const setupEndpoints = new Set();
  const events = [];
  let phase = opts.phase ?? 'setup';

  const markBypass = (event) => {
    event.bypass = true;
    try {
      opts.onBypass?.(event);
    } catch {
      // observer callback must never break the detector
    }
  };

  const resolve = (event, socket) => {
    const endpoint = endpointOf(socket);
    event.endpoint = endpoint;
    event.host = socket?.servername ?? socket?._host ?? socket?.remoteAddress ?? null;
    if (event.phase === 'setup') {
      if (endpoint) {
        setupEndpoints.add(endpoint);
        event.allowed = 'tunnel-setup';
      }
      return;
    }
    if (event.phase !== 'app') return;
    if (endpoint && setupEndpoints.has(endpoint)) {
      event.allowed = 'tunnel-infrastructure';
      event.bypass = false;
      return;
    }
    // Fail closed: an app-phase socket to anything outside the setup set is a bypass, and so is
    // one that never resolved (stalled DNS/TCP) within the resolve window.
    markBypass(event);
  };

  const subscriber = (msg) => {
    const socket = msg?.socket ?? msg;
    const event = { phase, at: Date.now() - startedAt, endpoint: null, host: null, bypass: false, resolved: false, timedOut: false };
    events.push(event);

    const finish = () => {
      if (event.resolved) return;
      event.resolved = true;
      resolve(event, socket);
    };

    // Node publishes `net.client.socket` while the socket is still pending: `connecting` is
    // false on recent Node versions, `pending` is true until the connection is established.
    if ((socket?.connecting || socket?.pending) && typeof socket.once === 'function') {
      socket.once('connect', finish);
      socket.once('error', finish);
      // If neither fires within a few seconds the connection is stuck. In the app phase an
      // unresolved direct connection is treated as a bypass (fail closed), not discarded.
      const timer = setTimeout(() => {
        event.timedOut = true;
        finish();
      }, 4000);
      if (typeof timer.unref === 'function') timer.unref();
    } else {
      finish();
    }
  };

  diagnostics.subscribe('net.client.socket', subscriber);

  const bypasses = () => events.filter((e) => e.phase === 'app' && e.bypass);

  return {
    /** Endpoints contacted during setup = the declared clearnet exceptions (tunnel infrastructure). */
    get setupEndpoints() {
      return [...setupEndpoints].sort();
    },
    /** Endpoints contacted directly (outside the tunnel) during the app phase. Empty when clean. */
    get appHosts() {
      return [...new Set(bypasses().map((e) => e.endpoint ?? e.host ?? 'unknown'))].sort();
    },
    get events() {
      return events.map((e) => ({ ...e }));
    },
    get bypasses() {
      return bypasses().map((e) => ({ ...e }));
    },
    get phase() {
      return phase;
    },
    /** Switch to the app phase. From here on, any new non-tunnel endpoint is a bypass. */
    enterAppPhase() {
      phase = 'app';
    },
    /** Throw if anything bypassed the tunnel (or if the detector was never armed for the app phase). */
    assertClean() {
      if (phase !== 'app') throw new Error(`detector was still in "${phase}" phase; call enterAppPhase() first`);
      const bad = bypasses();
      if (bad.length) throw new BypassDetectedError(bad);
    },
    stop() {
      diagnostics.unsubscribe('net.client.socket', subscriber);
    },
    summary() {
      return {
        phase,
        setupEndpoints: [...setupEndpoints].sort(),
        bypasses: bypasses().length,
        socketsObserved: events.length,
        appSockets: events.filter((e) => e.phase === 'app').length,
      };
    },
  };
}
