// Thin, stateless JSON-RPC passthrough to the BSC testnet node.
// The app has no database and no indexer: every read is an eth_call against SottoRFQ.
// Proxying keeps the upstream RPC URL (and any API key added later) server-side and lets
// us retry the public node's occasional dropped connections.

const UPSTREAM =
  process.env.RPC_URL ?? process.env.NEXT_PUBLIC_RPC_URL ?? 'https://bsc-testnet-rpc.publicnode.com';

export const dynamic = 'force-dynamic';

async function forward(body: string): Promise<Response> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetch(UPSTREAM, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body,
        cache: 'no-store',
        signal: AbortSignal.timeout(20_000),
      });
      const text = await res.text();
      if (res.ok || res.status === 400) {
        // 400 is JSON-RPC's own error envelope (e.g. revert data) — pass it through untouched.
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

export async function POST(request: Request) {
  return forward(await request.text());
}

export async function GET() {
  return new Response('Sotto RPC passthrough — POST JSON-RPC here.', { status: 200 });
}
