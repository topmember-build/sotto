// Read-only Sepolia JSON-RPC passthrough for the Zama SDK's KMSGeneration key check.
// The FHE SDK reads the on-chain key/CRS digests from Sepolia before encrypting; routing that
// check through this same-origin proxy keeps the browser off third-party RPCs and uses the
// reliable default host (sepolia.drpc.org).

import { proxyRpc } from '@/lib/rpcProxy';

const UPSTREAM = process.env.SEPOLIA_RPC_URL ?? 'https://sepolia.drpc.org';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  return proxyRpc(request, UPSTREAM);
}

export async function GET() {
  return new Response('Sotto Sepolia RPC passthrough (read-only, FHE key verification). POST JSON-RPC here.', {
    status: 200,
  });
}
