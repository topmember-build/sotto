import dc from 'node:diagnostics_channel';

let phase = 'setup';
const t0 = Date.now();
dc.subscribe('net.client.socket', (msg) => {
  const s = msg.socket;
  let connected = null;
  if (s && typeof s.once === 'function') s.once('connect', () => { connected = `${s.remoteAddress}:${s.remotePort}`; console.log(`    connected: ${connected}`); });
  console.log(`[${phase}] +${((Date.now() - t0) / 1000).toFixed(2)}s socket host=${s?.servername ?? s?._host ?? '?'}`);
});

const mix = await import('@nymproject/mix-fetch');
await mix.setupMixTunnel();
phase = 'app';
console.log(`--- tunnel ready at +${((Date.now() - t0) / 1000).toFixed(1)}s ---`);

const r1 = await mix.mixFetch('https://bsc-testnet-rpc.publicnode.com', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"jsonrpc":"2.0","id":1,"method":"eth_chainId","params":[]}' });
console.log('rpc1', r1.status, (await r1.text()).slice(0, 80));
const r2 = await mix.mixFetch('https://api.ipify.org?format=json');
console.log('ip', (await r2.text()).slice(0, 80));

// now test the Zama SDK encrypt with globalThis.fetch replaced by mixFetch
const realFetch = globalThis.fetch;
globalThis.fetch = (input, init) => {
  const url = typeof input === 'string' ? input : input.url ?? String(input);
  console.log(`    [patched fetch] ${url.slice(0, 90)}`);
  return mix.mixFetch(input, init);
};
try {
  const { ZamaSDK } = await import('@zama-fhe/sdk');
  const { bscTestnet: bscFhe } = await import('@zama-fhe/sdk/chains');
  const { node } = await import('@zama-fhe/sdk/node');
  const { createConfig } = await import('@zama-fhe/sdk/viem');
  const { createPublicClient, createWalletClient, http } = await import('viem');
  const { privateKeyToAccount } = await import('viem/accounts');
  const { bscTestnet } = await import('viem/chains');
  const { readFileSync } = await import('node:fs');
  const pk = JSON.parse(readFileSync('.sotto-wallets.json', 'utf8')).sellers[2];
  const account = privateKeyToAccount(pk);
  const chain = { ...bscFhe, network: 'https://bsc-testnet-rpc.publicnode.com' };
  const publicClient = createPublicClient({ chain: bscTestnet, transport: http('https://bsc-testnet-rpc.publicnode.com', { fetchFn: mix.mixFetch, timeout: 90_000, retryCount: 0 }) });
  const walletClient = createWalletClient({ account, chain: bscTestnet, transport: http('https://bsc-testnet-rpc.publicnode.com', { fetchFn: mix.mixFetch, timeout: 90_000, retryCount: 0 }) });
  const sdk = new ZamaSDK(createConfig({ chains: [chain], publicClient, walletClient, relayers: { [chain.id]: node() } }));
  const t = Date.now();
  const enc = await sdk.encrypt({ values: [{ type: 'euint64', value: 40000000000n }, { type: 'euint64', value: 30n }], contractAddress: '0x088a1c5d93a06fe43a28dfbf3b845d34e4a842d3', userAddress: account.address });
  console.log(`encrypt OK in ${Date.now() - t}ms handles=${enc.encryptedValues.length} proof=${String(enc.inputProof).slice(0, 18)}…`);
} catch (e) {
  console.log('encrypt ERR', e?.message ?? e);
}
globalThis.fetch = realFetch;
phase = 'done';
await mix.disconnectMixTunnel().catch(() => {});
process.exit(0);
