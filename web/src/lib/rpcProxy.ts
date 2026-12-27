// Server-only JSON-RPC passthrough used by /api/rpc (BSC testnet) and /api/sepolia (FHE key check).
//
// The app never sends transactions through these routes: wallet transactions are signed and
// broadcast by the user's EIP-1193 wallet. These routes only proxy chain reads, so they accept a
// read-only method allowlist, reject batches, bound request and response bodies while streaming,
// bound the per-instance rate-limit table and apply a best-effort per-client rate limit.
// All allowed methods are idempotent, which makes the single retry safe.

const READ_METHODS = new Set([
  'eth_blockNumber',
  'eth_call',
  'eth_chainId',
  'eth_estimateGas',
  'eth_feeHistory',
  'eth_gasPrice',
  'eth_getBalance',
  'eth_getBlockByHash',
  'eth_getBlockByNumber',
  'eth_getCode',
  'eth_getLogs',
  'eth_getStorageAt',
  'eth_getTransactionByHash',
  'eth_getTransactionCount',
  'eth_getTransactionReceipt',
  'eth_maxPriorityFeePerGas',
  'eth_syncing',
  'net_version',
  'web3_clientVersion',
]);

const MAX_BODY_BYTES = 32 * 1024;
const MAX_RESPONSE_BYTES = 1024 * 1024;
const RATE_WINDOW_MS = 10_000;
const RATE_MAX = 150;
const MAX_BUCKETS = 5_000;
const MAX_LOG_BLOCK_RANGE = 2_000n;
const UPSTREAM_ATTEMPTS = 2;
const UPSTREAM_TIMEOUT_MS = 15_000;

const buckets = new Map<string, { start: number; count: number }>();

function jsonError(id: unknown, code: number, message: string, status: number): Response {
  return new Response(JSON.stringify({ jsonrpc: '2.0', id: id ?? null, error: { code, message } }), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  });
}

// Client-supplied forwarding headers are only trusted when a platform or reverse proxy is known
// to overwrite them. A direct `next start` deployment falls back to one shared bucket key.
function clientKey(request: Request): string {
  if (request.headers.has('x-vercel-id')) {
    const vercelIp = request.headers.get('x-vercel-forwarded-for')?.split(',')[0]?.trim();
    if (vercelIp) return vercelIp;
    const realIp = request.headers.get('x-real-ip')?.trim();
    if (realIp) return realIp;
  } else if (process.env.TRUST_PROXY_HEADERS === '1') {
    const realIp = request.headers.get('x-real-ip')?.trim();
    if (realIp) return realIp;
  }
  return 'local';
}

function rateLimited(request: Request): boolean {
  const key = clientKey(request);
  const now = Date.now();
  const bucket = buckets.get(key);
  if (!bucket || now - bucket.start > RATE_WINDOW_MS) {
    if (buckets.size >= MAX_BUCKETS) {
      for (const [oldKey, oldValue] of buckets) {
        if (now - oldValue.start > RATE_WINDOW_MS) buckets.delete(oldKey);
      }
      while (buckets.size >= MAX_BUCKETS) {
        const oldest = buckets.keys().next().value;
        if (oldest === undefined) break;
        buckets.delete(oldest);
      }
    }
    buckets.set(key, { start: now, count: 1 });
    return false;
  }
  bucket.count += 1;
  return bucket.count > RATE_MAX;
}

// Reads at most `limit` bytes from a stream, cancelling the stream as soon as the limit is passed.
// Returns null when the stream exceeds the limit.
async function readLimitedText(stream: ReadableStream<Uint8Array> | null, limit: number): Promise<string | null> {
  if (!stream) return '';
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value || value.byteLength === 0) continue;
      total += value.byteLength;
      if (total > limit) {
        await reader.cancel().catch(() => undefined);
        return null;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(merged);
}

async function forward(body: string, upstream: string): Promise<Response> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= UPSTREAM_ATTEMPTS; attempt++) {
    try {
      const res = await fetch(upstream, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body,
        cache: 'no-store',
        signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
      });
      if (res.ok || res.status === 400) {
        // 400 is JSON-RPC's own error envelope (e.g. revert data). Pass it through untouched.
        const text = await readLimitedText(res.body, MAX_RESPONSE_BYTES);
        if (text !== null) {
          return new Response(text, {
            status: res.status,
            headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
          });
        }
        lastError = new Error('upstream response too large');
      } else {
        await res.body?.cancel().catch(() => undefined);
        lastError = new Error(`upstream HTTP ${res.status}`);
      }
    } catch (e) {
      lastError = e;
    }
    if (attempt < UPSTREAM_ATTEMPTS) await new Promise((r) => setTimeout(r, 250 * attempt));
  }
  return new Response(
    JSON.stringify({
      jsonrpc: '2.0',
      id: null,
      error: {
        code: -32000,
        message: `RPC upstream unavailable: ${lastError instanceof Error ? lastError.message : 'unknown'}`,
      },
    }),
    { status: 502, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } },
  );
}

function logFilterProblem(method: string, params: unknown): string | null {
  if (method !== 'eth_getLogs') return null;
  const filter = Array.isArray(params) ? params[0] : null;
  if (!filter || typeof filter !== 'object') return 'eth_getLogs requires a filter object.';
  const f = filter as Record<string, unknown>;
  if (typeof f.blockHash === 'string') return null;
  if (typeof f.fromBlock !== 'string' || typeof f.toBlock !== 'string') {
    return 'eth_getLogs requires hex fromBlock and toBlock.';
  }
  if (!/^0x[0-9a-fA-F]{1,16}$/.test(f.fromBlock) || !/^0x[0-9a-fA-F]{1,16}$/.test(f.toBlock)) {
    return 'eth_getLogs requires hex fromBlock and toBlock.';
  }
  const from = BigInt(f.fromBlock);
  const to = BigInt(f.toBlock);
  if (to < from || to - from > MAX_LOG_BLOCK_RANGE) {
    return 'eth_getLogs block range too large (max 2000 blocks).';
  }
  return null;
}

export async function proxyRpc(request: Request, upstream: string): Promise<Response> {
  if (rateLimited(request)) return jsonError(null, -32005, 'Rate limit exceeded. Try again in a few seconds.', 429);

  const declared = Number(request.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) {
    return jsonError(null, -32600, 'Request body too large.', 413);
  }
  const text = await readLimitedText(request.body, MAX_BODY_BYTES);
  if (text === null) return jsonError(null, -32600, 'Request body too large.', 413);
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return jsonError(null, -32700, 'Parse error.', 400);
  }
  if (Array.isArray(parsed) || typeof parsed !== 'object' || parsed === null) {
    return jsonError(null, -32600, 'Batch requests are not supported on this proxy.', 400);
  }
  const call = parsed as { id?: unknown; method?: unknown; params?: unknown };
  if (typeof call.method !== 'string' || !READ_METHODS.has(call.method)) {
    return jsonError(
      call.id,
      -32601,
      `Method not allowed on this read-only proxy: ${String(call.method).slice(0, 48)}`,
      403,
    );
  }
  const params = call.params ?? [];
  const problem = logFilterProblem(call.method, params);
  if (problem) return jsonError(call.id, -32602, problem, 400);
  return forward(JSON.stringify({ jsonrpc: '2.0', id: call.id ?? 1, method: call.method, params }), upstream);
}
