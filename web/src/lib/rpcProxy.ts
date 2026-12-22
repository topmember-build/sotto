// Server-only JSON-RPC passthrough used by /api/rpc (BSC testnet) and /api/sepolia (FHE key check).
//
// The app never sends transactions through these routes: wallet transactions are signed and
// broadcast by the user's EIP-1193 wallet. These routes only proxy chain reads, so they accept a
// read-only method allowlist, reject batches, cap the body size and apply a best-effort rate limit.
// All allowed methods are idempotent, which makes the short retry loop safe.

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
  'eth_getBlockReceipts',
  'eth_getCode',
  'eth_getLogs',
  'eth_getProof',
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
const RATE_WINDOW_MS = 10_000;
const RATE_MAX = 150;
const buckets = new Map<string, { start: number; count: number }>();

function jsonError(id: unknown, code: number, message: string, status: number): Response {
  return new Response(JSON.stringify({ jsonrpc: '2.0', id: id ?? null, error: { code, message } }), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  });
}

function rateLimited(request: Request): boolean {
  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || request.headers.get('x-real-ip') || 'local';
  const now = Date.now();
  const bucket = buckets.get(ip);
  if (!bucket || now - bucket.start > RATE_WINDOW_MS) {
    buckets.set(ip, { start: now, count: 1 });
    if (buckets.size > 5000) {
      for (const [key, value] of buckets) {
        if (now - value.start > RATE_WINDOW_MS) buckets.delete(key);
      }
    }
    return false;
  }
  bucket.count += 1;
  return bucket.count > RATE_MAX;
}

async function forward(body: string, upstream: string): Promise<Response> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetch(upstream, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body,
        cache: 'no-store',
        signal: AbortSignal.timeout(20_000),
      });
      const text = await res.text();
      if (res.ok || res.status === 400) {
        // 400 is JSON-RPC's own error envelope (e.g. revert data). Pass it through untouched.
        return new Response(text, {
          status: res.status,
          headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
        });
      }
      lastError = new Error(`upstream HTTP ${res.status}`);
    } catch (e) {
      lastError = e;
    }
    await new Promise((r) => setTimeout(r, 250 * attempt));
  }
  return new Response(
    JSON.stringify({
      jsonrpc: '2.0',
      id: null,
      error: { code: -32000, message: `RPC upstream unavailable: ${lastError instanceof Error ? lastError.message : 'unknown'}` },
    }),
    { status: 502, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } },
  );
}

export async function proxyRpc(request: Request, upstream: string): Promise<Response> {
  if (rateLimited(request)) return jsonError(null, -32005, 'Rate limit exceeded. Try again in a few seconds.', 429);

  const text = await request.text();
  if (new TextEncoder().encode(text).length > MAX_BODY_BYTES) {
    return jsonError(null, -32600, 'Request body too large.', 413);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return jsonError(null, -32700, 'Parse error.', 400);
  }
  if (Array.isArray(parsed) || typeof parsed !== 'object' || parsed === null) {
    return jsonError(null, -32600, 'Batch requests are not supported on this proxy.', 400);
  }
  const call = parsed as { id?: unknown; method?: unknown };
  if (typeof call.method !== 'string' || !READ_METHODS.has(call.method)) {
    return jsonError(call.id, -32601, `Method not allowed on this read-only proxy: ${String(call.method).slice(0, 48)}`, 403);
  }
  return forward(JSON.stringify({ jsonrpc: '2.0', id: call.id ?? 1, method: call.method, params: (parsed as { params?: unknown }).params ?? [] }), upstream);
}
