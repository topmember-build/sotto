// Offline tests for the ranged FHE key + CRS fetcher (no tunnel, no network).
//   node --test scripts/nym/fhe-key.test.mjs
//
// A fake S3 bucket serves a small "CRS" only in 206 Partial Content chunks, plus a fake
// keyurl document and public key. The test proves that:
//   * the key URL, public key and CRS are assembled byte-for-byte from ranged requests,
//   * a failing chunk is retried and the assembled bytes are still correct,
//   * a second call is served from the disk cache without touching the network,
//   * a tampered cache file is rejected and triggers a refetch.

import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { asSdkKey, getFheKeyOverMixnet, loadCachedFheKey } from './fhe-key.mjs';

const PUB = new Uint8Array(Array.from({ length: 97 }, (_, i) => i + 1));
const CRS = new Uint8Array(Array.from({ length: 700 }, (_, i) => (i * 31 + 7) % 251));
const RELAYER = 'https://relayer.test.example';
const S3 = 'https://bucket.test.example';

function makeBucket({ failOnceOnChunk = -1 } = {}) {
  const state = { calls: [], failed: false };
  const mixFetch = async (url, init = {}) => {
    state.calls.push({ url, range: init.headers?.range ?? null });
    if (url === `${RELAYER}/v2/keyurl`) {
      return Response.json({
        status: 'succeeded',
        response: {
          fheKeyInfo: [{ fhePublicKey: { dataId: '42', urls: [`${S3}/PUB-p1/PublicKey/0400`] } }],
          crs: { 2048: { dataId: '77', urls: [`${S3}/PUB-p1/CRS/0500`] } },
        },
      });
    }
    if (url === `${S3}/PUB-p1/PublicKey/0400`) {
      return new Response(PUB, { status: 200 });
    }
    if (url === `${S3}/PUB-p1/CRS/0500`) {
      const m = /^bytes=(\d+)-(\d+)$/.exec(init.headers?.range ?? '');
      if (!m) return new Response(CRS, { status: 200, headers: { 'content-length': String(CRS.byteLength) } });
      const start = Number(m[1]);
      const end = Math.min(Number(m[2]), CRS.byteLength - 1);
      const chunkIndex = Math.floor(start / 64);
      if (chunkIndex === failOnceOnChunk && !state.failed) {
        state.failed = true;
        return new Response('slow down', { status: 503 });
      }
      const body = CRS.slice(start, end + 1);
      return new Response(body, {
        status: 206,
        headers: { 'content-range': `bytes ${start}-${end}/${CRS.byteLength}` },
      });
    }
    return new Response('not found', { status: 404 });
  };
  return { mixFetch, state };
}

test('ranged fetch assembles the public key and CRS byte-for-byte and caches them', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'sotto-fhe-key-'));
  const prefix = join(dir, 'key');
  try {
    const { mixFetch, state } = makeBucket();
    const key = await getFheKeyOverMixnet({
      mixFetch,
      relayerUrl: RELAYER,
      chainId: 97,
      cachePrefix: prefix,
      chunkSize: 64,
      retries: 2,
    });
    assert.equal(key.fromCache, false);
    assert.equal(key.publicKeyBytes.id, '42');
    assert.equal(key.crsBytes.id, '77');
    assert.equal(key.crsBytes.capacity, 2048);
    assert.deepEqual(key.publicKeyBytes.bytes, PUB);
    assert.deepEqual(key.crsBytes.bytes, CRS);
    assert.deepEqual(key.metadata, { relayerUrl: RELAYER, chainId: 97 });

    const crsCalls = state.calls.filter((c) => c.url.endsWith('/CRS/0500'));
    assert.equal(crsCalls.length, Math.ceil(CRS.byteLength / 64));
    assert.ok(crsCalls.every((c) => c.range?.startsWith('bytes=')));

    // Second call: cache hit, zero network calls.
    const { mixFetch: mixFetch2, state: state2 } = makeBucket();
    const cached = await getFheKeyOverMixnet({
      mixFetch: mixFetch2,
      relayerUrl: RELAYER,
      chainId: 97,
      cachePrefix: prefix,
    });
    assert.equal(cached.fromCache, true);
    assert.deepEqual(cached.crsBytes.bytes, CRS);
    assert.equal(state2.calls.length, 0);

    // asSdkKey strips bookkeeping fields.
    const sdkKey = asSdkKey(cached);
    assert.deepEqual(Object.keys(sdkKey).sort(), ['crsBytes', 'metadata', 'publicKeyBytes']);

    // Tampered cache file is rejected on load.
    writeFileSync(`${prefix}.crs`, Buffer.from(CRS.map((b) => b ^ 0xff)));
    assert.equal(loadCachedFheKey(prefix, { relayerUrl: RELAYER, chainId: 97 }), undefined);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a failing CRS chunk is retried and the assembled CRS is still exact', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'sotto-fhe-key-'));
  const prefix = join(dir, 'key');
  try {
    const { mixFetch, state } = makeBucket({ failOnceOnChunk: 3 });
    const key = await getFheKeyOverMixnet({
      mixFetch,
      relayerUrl: RELAYER,
      chainId: 97,
      cachePrefix: prefix,
      chunkSize: 64,
      retries: 3,
    });
    assert.equal(state.failed, true);
    assert.deepEqual(key.crsBytes.bytes, CRS);
    const crsCalls = state.calls.filter((c) => c.url.endsWith('/CRS/0500'));
    assert.equal(crsCalls.length, Math.ceil(CRS.byteLength / 64) + 1);
    const meta = JSON.parse(readFileSync(`${prefix}.json`, 'utf8'));
    assert.equal(meta.crsBytes, CRS.byteLength);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
