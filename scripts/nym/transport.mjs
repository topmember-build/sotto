// Sotto's Nym network layer: every app request goes through the mixnet, or it throws.
//
//   enterMixnetApp({ allowHosts }): arms the bypass detector, brings the tunnel up, switches to
//     the app phase, and replaces `globalThis.fetch` with a fail-closed wrapper:
//       * allowlisted https hosts  → routed through @nymproject/mix-fetch (the mixnet)
//       * data: URLs               → passed to the real fetch (SDK feature probe; no network)
//       * anything else            → throws ClearnetBlockedError
//   transport(url): a viem HTTP transport whose fetchFn is the mixnet fetch.
//
// Because the wrapper owns `globalThis.fetch`, libraries that fetch internally (the Zama SDK's
// relayer client for encrypt/decrypt) are routed through the mixnet without patching them. The
// diagnostics-channel detector is the independent second check: it watches actual sockets.

import { mixFetch, setupMixTunnel, disconnectMixTunnel, getTunnelState } from '@nymproject/mix-fetch';
import { http, keccak256 } from 'viem';

import { startBypassDetector } from './bypass-detector.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const RETRYABLE_HTTP = new Set([408, 425, 429, 500, 502, 503, 504]);
const DUPLICATE_BROADCAST = /already known|known transaction|already imported|already exists/i;

export class ClearnetBlockedError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ClearnetBlockedError';
  }
}

/** The Nym exit node's own HTTP transport (Sepolia RPC): used only to read the KMSGeneration key digests. */
// The SDK verifies the FHE key against KMSGeneration on Sepolia even when the host chain is BSC.
// The SDK gives each key-verification request 10 s. Through the mixnet, publicnode's Sepolia
// endpoint exceeded that in one probe (POSTs aborted at 10 s), while sepolia.drpc.org answered
// in about 0.8 to 1.3 s, so drpc is the default here. Override with SEPOLIA_RPC_URL if needed;
// the configured host is allowlisted either way.
export const SEPOLIA_RPC = process.env.SEPOLIA_RPC_URL ?? 'https://sepolia.drpc.org';

/**
 * Every host the app phase is allowed to reach, and only these:
 *   - BSC testnet RPC: SottoRFQ reads and transactions
 *   - Sepolia RPC: the FHE SDK checks the relayer's key and CRS against the KMSGeneration
 *     contract on Sepolia before encrypting; those reads ride the mixnet like everything else
 *   - Zama testnet relayer: encrypt, public decrypt
 *   - Zama public key bucket: FHE public key and CRS bytes
 */
export const ALLOWED_HOSTS = [
  'bsc-testnet-rpc.publicnode.com',
  new URL(SEPOLIA_RPC).hostname,
  'relayer.testnet.zama.org',
  'zama-mpc-testnet-public-efd88e2b.s3.eu-west-1.amazonaws.com',
];

/**
 * Point the Zama chain preset at the mixnet-routed RPCs. The preset's keyVerification chain
 * is Sepolia (that is where KMSGeneration lives); rewrite its network too so the SDK's
 * key check talks to the Sepolia host through the same fail-closed fetch wrapper.
 */
export function withMixnetChain(chain, rpc, sepoliaRpc = SEPOLIA_RPC) {
  const inner = chain.keyVerification?.chain;
  return {
    ...chain,
    network: rpc,
    ...(inner
      ? {
          keyVerification: {
            ...chain.keyVerification,
            chain: { ...inner, network: sepoliaRpc },
          },
        }
      : {}),
  };
}

export function hostOf(input) {
  const raw = typeof input === 'string' ? input : input instanceof URL ? input.href : input?.url;
  if (typeof raw !== 'string') return null;
  try {
    return new URL(raw).hostname.toLowerCase();
  } catch {
    return null;
  }
}

/**
 * Wrap `mixFetch` so it refuses anything that is not an allowlisted HTTPS host.
 * @param {{ allowHosts: string[] }} opts
 */
export function createNymFetch({ allowHosts, trace = false }) {
  const allowed = new Set(allowHosts.map((h) => h.toLowerCase()));
  const calls = [];
  const nymFetch = async (input, init) => {
    const raw = typeof input === 'string' ? input : input instanceof URL ? input.href : input?.url;
    let url;
    try {
      url = new URL(raw);
    } catch {
      throw new ClearnetBlockedError(`refusing request with an unparseable URL: ${String(raw).slice(0, 60)}`);
    }
    if (url.protocol !== 'https:') {
      throw new ClearnetBlockedError(`refusing ${url.protocol} request to ${url.host}: the mixnet only carries HTTPS`);
    }
    if (!allowed.has(url.hostname.toLowerCase())) {
      throw new ClearnetBlockedError(
        `refusing clearnet request to ${url.hostname}: not an allowlisted host (${[...allowed].join(', ')})`,
      );
    }
    const method = init?.method ?? 'GET';
    const at = Date.now();
    calls.push({ host: url.hostname, method, path: url.pathname, at });
    if (trace) console.log(`[nym-fetch] -> ${method} ${url.hostname}${url.pathname}`);
    try {
      const res = await mixFetch(raw, init);
      if (trace) console.log(`[nym-fetch] <- ${res.status} ${method} ${url.hostname}${url.pathname} ${Date.now() - at}ms`);
      return res;
    } catch (e) {
      if (trace) console.log(`[nym-fetch] !! ${method} ${url.hostname}${url.pathname} ${Date.now() - at}ms ${e?.message ?? e}`);
      throw e;
    }
  };
  return { fetch: nymFetch, calls, allowedHosts: [...allowed] };
}

/**
 * Bound each mixnet attempt and retry one that stalls, drops or gets a transient HTTP status.
 * The public mixnet occasionally leaves a single request unanswered; in the first GATE D run a
 * viem request hung until the transport's 120 s timeout even though the transaction it was
 * waiting on had already been mined. This wrapper keeps the whole run from dying on one stall.
 *
 * Repeating a request is safe for JSON-RPC reads, receipt polls and the SDK's relayer calls.
 * A raw transaction broadcast is repeated with the identical signed bytes: if the first attempt
 * reached the node, the resubmission is answered "already known" or "nonce too low", which means
 * the transaction exists, so the original hash keccak256(rawTx) is returned as the result.
 *
 * The caller's own signal (for example the SDK's 10 s key-check timeout) is never overridden:
 * once it aborts, the wrapper stops.
 *
 * @param {(input: any, init?: any) => Promise<Response>} fetchFn
 * @param {{ attemptTimeoutMs?: number, attempts?: number, retryDelayMs?: number }} [opts]
 */
export function createResilientFetch(fetchFn, { attemptTimeoutMs = 40_000, attempts = 3, retryDelayMs = 1_500 } = {}) {
  return async function resilientFetch(input, init = {}) {
    const raw = typeof input === 'string' ? input : input instanceof URL ? input.href : (input?.url ?? String(input));
    const outer = init?.signal ?? null;
    let label = 'POST';
    let rpcId = null;
    let rawTx = null;
    let txHash = null;
    try {
      const host = new URL(raw).hostname;
      label = `POST ${host}`;
      if (typeof init?.body === 'string') {
        const parsed = JSON.parse(init.body);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          if (parsed.method) label = `${parsed.method} ${host}`;
          rpcId = parsed.id ?? null;
          if (parsed.method === 'eth_sendRawTransaction' && typeof parsed.params?.[0] === 'string') {
            rawTx = parsed.params[0];
            txHash = keccak256(rawTx);
          }
        }
      }
    } catch {
      // Not JSON (or an unparseable URL): leave the label generic and pass the request through.
    }

    let lastReason = 'no attempt made';
    for (let attempt = 1; attempt <= attempts; attempt++) {
      if (outer?.aborted) throw new DOMException('The operation was aborted.', 'AbortError');
      const controller = new AbortController();
      let timer;
      const timeout = new Promise((_, reject) => {
        timer = setTimeout(() => {
          controller.abort();
          reject(new Error(`no reply in ${attemptTimeoutMs / 1000}s`));
        }, attemptTimeoutMs);
      });
      const signal = outer ? AbortSignal.any([outer, controller.signal]) : controller.signal;
      try {
        const pending = fetchFn(input, { ...init, signal });
        pending.catch(() => {});
        const res = await Promise.race([pending, timeout]);
        if (RETRYABLE_HTTP.has(res.status) && attempt < attempts) {
          lastReason = `HTTP ${res.status}`;
        } else if (rawTx) {
          // Inspect the JSON-RPC answer of a broadcast for a duplicate-transaction reply.
          const text = await res.text();
          const duplicate = DUPLICATE_BROADCAST.test(text) || (attempt > 1 && /nonce too low/i.test(text));
          if (duplicate) {
            console.log(`[nym-fetch] ${label}: already on the node, returning ${txHash}`);
            return new Response(JSON.stringify({ jsonrpc: '2.0', id: rpcId, result: txHash }), {
              status: 200,
              headers: { 'content-type': 'application/json' },
            });
          }
          return new Response(text, { status: res.status, statusText: res.statusText, headers: res.headers });
        } else {
          return res;
        }
      } catch (e) {
        if (outer?.aborted || e?.name === 'ClearnetBlockedError') throw e;
        lastReason = controller.signal.aborted ? `no reply in ${attemptTimeoutMs / 1000}s` : (e?.message ?? String(e));
      } finally {
        clearTimeout(timer);
      }
      if (attempt < attempts) {
        console.log(`[nym-fetch] retry ${attempt}/${attempts - 1}: ${label}: ${lastReason}`);
        await sleep(retryDelayMs * attempt);
      }
    }
    throw new Error(`${label} failed after ${attempts} attempts: ${lastReason}`);
  };
}

/**
 * Bring the mixnet tunnel up and enter the app phase.
 *
 * @param {{
 *   allowHosts: string[],
 *   tunnelOpts?: import('@nymproject/mix-fetch').SetupMixTunnelOpts,
 *   quiet?: boolean,
 * }} opts
 */
export async function enterMixnetApp({ allowHosts, tunnelOpts, quiet = false }) {
  if (!allowHosts?.length) throw new Error('enterMixnetApp: allowHosts is required (explicit allowlist, fail-closed)');

  // 1. Detector first: it must observe the tunnel's own setup connections.
  const detector = startBypassDetector();

  // 2. Tunnel up.
  const t0 = Date.now();
  await setupMixTunnel(tunnelOpts);
  const setupSeconds = (Date.now() - t0) / 1000;
  const state = await getTunnelState().catch(() => null);
  if (state && state.state !== 'ready') throw new Error(`mixnet tunnel did not become ready (state=${state.state})`);

  // 3. App phase: nothing direct from here on.
  detector.enterAppPhase();

  // 4. Fail-closed global fetch. NYM_TRACE=1 prints every request and reply line.
  const nym = createNymFetch({ allowHosts, trace: process.env.NYM_TRACE === '1' });
  // Every attempt is bounded at 40 s and retried up to 3 times; see createResilientFetch.
  const resilient = createResilientFetch(nym.fetch);
  const realFetch = globalThis.fetch;
  const blocked = [];
  const guardFetch = async (input, init) => {
    const raw = typeof input === 'string' ? input : input instanceof URL ? input.href : input?.url;
    if (typeof raw === 'string' && raw.startsWith('data:')) {
      // SDK capability probe (a data: URL), no network involved.
      return realFetch(input, init);
    }
    try {
      return await resilient(input, init);
    } catch (e) {
      if (e instanceof ClearnetBlockedError) {
        blocked.push({ url: String(raw).slice(0, 120), message: e.message, at: Date.now() });
        if (process.env.NYM_TRACE === '1') console.log(`[nym-fetch] BLOCKED ${String(raw).slice(0, 120)} (${e.message})`);
      }
      throw e;
    }
  };
  globalThis.fetch = guardFetch;

  // Stable marker: scripts/nym/supervise.mjs retries a fresh process only when this never prints.
  console.log(`[nym] TUNNEL_READY setup=${setupSeconds.toFixed(1)}s`);
  if (!quiet) {
    console.log(`  Nym tunnel ready in ${setupSeconds.toFixed(1)}s (app phase: direct clearnet now throws)`);
  }

  return {
    detector,
    fetch: nym.fetch,
    calls: nym.calls,
    blocked,
    setupSeconds,
    /** A viem HTTP transport that can only speak through the mixnet (bounded attempts, retries). */
    transport(url, { timeout = 150_000, retryCount = 0 } = {}) {
      return http(url, { fetchFn: resilient, timeout, retryCount });
    },
    /** Tear the tunnel down; asserts zero bypasses were detected during the app phase. */
    async close({ assert = true } = {}) {
      globalThis.fetch = realFetch;
      try {
        await disconnectMixTunnel();
      } catch {
        // tunnel already gone
      }
      if (assert) detector.assertClean();
      return detector.summary();
    },
  };
}
