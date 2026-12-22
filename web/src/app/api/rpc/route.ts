// Read-only JSON-RPC passthrough to the BSC testnet node (method allowlist lives in rpcProxy).
// The app has no database and no indexer: every read is an eth_call against SottoRFQ.
// Proxying keeps the upstream RPC URL (and any API key added later) server-side and lets
// us retry the public node's occasional dropped connections.

import { proxyRpc } from '@/lib/rpcProxy';

const UPSTREAM =
  process.env.RPC_URL ?? process.env.NEXT_PUBLIC_RPC_URL ?? 'https://bsc-testnet-rpc.publicnode.com';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  return proxyRpc(request, UPSTREAM);
}

export async function GET() {
  return new Response('Sotto RPC passthrough (read-only). POST JSON-RPC here.', { status: 200 });
}
