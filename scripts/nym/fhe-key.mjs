// Fetches the Zama FHE public key + CRS through the Nym mixnet, with a disk cache.
//
// The CRS is 4.57 MB. The smolmix tunnel carries roughly 8 to 20 KiB/s, and a single 4.57 MB
// mixFetch stalls well past any practical timeout, so the CRS is pulled as ranged requests
// (S3 answers 206 Partial Content, accept-ranges: bytes) and concatenated in memory. Every
// byte still crosses the mixnet; the Zama SDK then verifies key id + SHAKE256 digests against
// the on-chain KMSGeneration contract before it uses a single byte.
//
// The returned object is a structural FheEncryptionKeyBytes for `node({ fheEncryptionKey })`.

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

export const DEFAULT_RELAYER = 'https://relayer.testnet.zama.org';
export const DEFAULT_CHAIN_ID = 97;
export const DEFAULT_KEY_CACHE = '.cache/nym/fhe-key-97';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

function readMeta(prefix) {
  const metaPath = `${prefix}.json`;
  if (!existsSync(metaPath)) return null;
  try {
    return JSON.parse(readFileSync(metaPath, 'utf8'));
  } catch {
    return null;
  }
}

/**
 * Load a previously fetched key from disk. Returns undefined when absent or stale (size or
 * digest mismatch), so the caller falls back to a network fetch.
 */
export function loadCachedFheKey(prefix, { relayerUrl = DEFAULT_RELAYER, chainId = DEFAULT_CHAIN_ID, log = () => {} } = {}) {
  const meta = readMeta(prefix);
  if (!meta) return undefined;
  if (meta.relayerUrl !== relayerUrl || meta.chainId !== chainId) return undefined;
  const pubPath = `${prefix}.pub`;
  const crsPath = `${prefix}.crs`;
  if (!existsSync(pubPath) || !existsSync(crsPath)) return undefined;
  const pub = new Uint8Array(readFileSync(pubPath));
  const crs = new Uint8Array(readFileSync(crsPath));
  if (pub.byteLength !== meta.pubBytes || crs.byteLength !== meta.crsBytes) {
    log(`  key cache size mismatch (pub ${pub.byteLength}/${meta.pubBytes}, crs ${crs.byteLength}/${meta.crsBytes}); refetching`);
    return undefined;
  }
  if (sha256(pub) !== meta.pubSha256 || sha256(crs) !== meta.crsSha256) {
    log('  key cache digest mismatch; refetching');
    return undefined;
  }
  return {
    publicKeyBytes: { id: meta.publicKeyId, bytes: pub },
    crsBytes: { id: meta.crsId, capacity: meta.capacity, bytes: crs },
    metadata: { relayerUrl, chainId },
    fromCache: true,
    meta,
  };
}

function saveCachedFheKey(prefix, key) {
  mkdirSync(dirname(prefix), { recursive: true });
  const pub = Buffer.from(key.publicKeyBytes.bytes);
  const crs = Buffer.from(key.crsBytes.bytes);
  writeFileSync(`${prefix}.pub`, pub);
  writeFileSync(`${prefix}.crs`, crs);
  writeFileSync(
    `${prefix}.json`,
    JSON.stringify(
      {
        relayerUrl: key.metadata.relayerUrl,
        chainId: key.metadata.chainId,
        publicKeyId: key.publicKeyBytes.id,
        crsId: key.crsBytes.id,
        capacity: key.crsBytes.capacity,
        pubBytes: pub.byteLength,
        crsBytes: crs.byteLength,
        pubSha256: sha256(pub),
        crsSha256: sha256(crs),
        fetchSeconds: Math.round(((key.meta?.fetchSeconds ?? 0) + Number.EPSILON) * 10) / 10,
        fetchedAt: new Date().toISOString(),
      },
      null,
      2,
    ) + '\n',
  );
}

async function fetchChunk(mixFetch, url, start, end, timeoutMs) {
  const res = await mixFetch(url, {
    headers: { range: `bytes=${start}-${end}` },
    signal: AbortSignal.timeout(timeoutMs),
  });
  const buf = new Uint8Array(await res.arrayBuffer());
  return { status: res.status, buf, contentRange: res.headers.get('content-range') };
}

/**
 * Fetch key + CRS through the mixnet (or return the cached key).
 *
 * @param {{
 *   mixFetch: typeof import('@nymproject/mix-fetch').mixFetch,
 *   relayerUrl?: string,
 *   chainId?: number,
 *   cachePrefix?: string | null,
 *   log?: (line: string) => void,
 *   chunkSize?: number,
 *   chunkTimeoutMs?: number,
 *   retries?: number,
 *   refresh?: boolean,
 * }} opts
 */
export async function getFheKeyOverMixnet({
  mixFetch,
  relayerUrl = DEFAULT_RELAYER,
  chainId = DEFAULT_CHAIN_ID,
  cachePrefix = DEFAULT_KEY_CACHE,
  log = () => {},
  chunkSize = 64 * 1024,
  chunkTimeoutMs = 180_000,
  retries = 4,
  refresh = false,
} = {}) {
  if (typeof mixFetch !== 'function') throw new Error('getFheKeyOverMixnet: mixFetch is required');
  if (cachePrefix && !refresh) {
    const cached = loadCachedFheKey(cachePrefix, { relayerUrl, chainId, log });
    if (cached) {
      log(`  FHE key loaded from disk cache (${cached.publicKeyBytes.bytes.byteLength} B public key, ${cached.crsBytes.bytes.byteLength} B CRS)`);
      return cached;
    }
  }

  const t0 = Date.now();
  log('  GET keyurl through mixnet...');
  let keyJson;
  for (let attempt = 1; ; attempt++) {
    try {
      const keyRes = await mixFetch(`${relayerUrl}/v2/keyurl`, { signal: AbortSignal.timeout(120_000) });
      if (keyRes.status !== 200) throw new Error(`keyurl returned HTTP ${keyRes.status}`);
      keyJson = await keyRes.json();
      if (keyJson.status !== 'succeeded' || !keyJson.response) throw new Error(`keyurl status ${keyJson.status}`);
      break;
    } catch (e) {
      if (attempt >= retries) throw new Error(`keyurl fetch failed: ${e?.message ?? e}`);
      log(`  keyurl attempt ${attempt} failed (${e?.message ?? e}); retrying`);
      await sleep(1000 * attempt);
    }
  }
  const pubSource = keyJson.response.fheKeyInfo[0].fhePublicKey;
  const crsSource = keyJson.response.crs['2048'];
  const pubUrl = pubSource.urls[0];
  const crsUrl = crsSource.urls[0];
  log(`  keyurl ok in ${((Date.now() - t0) / 1000).toFixed(1)}s (key id ${String(pubSource.dataId).slice(0, 18)}..., crs id ${String(crsSource.dataId).slice(0, 18)}...)`);

  // 1. Public key: one small request (~33 KiB), retried.
  let pubBytes;
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await mixFetch(pubUrl, { signal: AbortSignal.timeout(chunkTimeoutMs) });
      if (res.status !== 200) throw new Error(`HTTP ${res.status}`);
      pubBytes = new Uint8Array(await res.arrayBuffer());
      break;
    } catch (e) {
      if (attempt >= retries) throw new Error(`FHE public key fetch failed: ${e?.message ?? e}`);
      log(`  public key attempt ${attempt} failed (${e?.message ?? e}); retrying`);
      await sleep(1000 * attempt);
    }
  }
  log(`  public key: ${pubBytes.byteLength} B in ${((Date.now() - t0) / 1000).toFixed(1)}s`);

  // 2. CRS: first range tells us the total size, then the rest follow sequentially. The tunnel
  //    shares one congestion window, so parallel ranges did not go faster in testing.
  const tCrs = Date.now();
  const first = await (async () => {
    for (let attempt = 1; ; attempt++) {
      try {
        return await fetchChunk(mixFetch, crsUrl, 0, chunkSize - 1, chunkTimeoutMs);
      } catch (e) {
        if (attempt >= retries) throw new Error(`CRS first range failed: ${e?.message ?? e}`);
        log(`  CRS first range attempt ${attempt} failed (${e?.message ?? e}); retrying`);
        await sleep(1000 * attempt);
      }
    }
  })();

  let total;
  let crsBytes;
  if (first.status === 200) {
    total = first.buf.byteLength;
    crsBytes = first.buf;
    log(`  CRS: server returned the full object in one response (${total} B)`);
  } else if (first.status === 206) {
    const m = /^bytes\s+0-(\d+)\/(\d+)$/.exec(first.contentRange ?? '');
    if (!m) throw new Error(`CRS range response has unexpected content-range: ${first.contentRange}`);
    total = Number(m[2]);
    if (first.buf.byteLength !== chunkSize) throw new Error(`CRS first range got ${first.buf.byteLength} bytes, expected ${chunkSize}`);
    crsBytes = new Uint8Array(total);
    crsBytes.set(first.buf, 0);
    log(`  CRS: ${total} B total, ${Math.ceil(total / chunkSize)} chunks of ${(chunkSize / 1024).toFixed(0)} KiB`);
    let received = first.buf.byteLength;
    let reported = 0;
    for (let start = chunkSize; start < total; start += chunkSize) {
      const end = Math.min(start + chunkSize - 1, total - 1);
      for (let attempt = 1; ; attempt++) {
        try {
          const part = await fetchChunk(mixFetch, crsUrl, start, end, chunkTimeoutMs);
          if (part.status !== 206 && part.status !== 200) throw new Error(`HTTP ${part.status}`);
          if (part.buf.byteLength !== end - start + 1) throw new Error(`got ${part.buf.byteLength} bytes, expected ${end - start + 1}`);
          crsBytes.set(part.buf, start);
          received += part.buf.byteLength;
          break;
        } catch (e) {
          if (attempt >= retries) throw new Error(`CRS range ${start}-${end} failed: ${e?.message ?? e}`);
          log(`  CRS range ${start}-${end} attempt ${attempt} failed (${e?.message ?? e}); retrying`);
          await sleep(1000 * attempt);
        }
      }
      const pct = Math.floor((received / total) * 100);
      if (pct >= reported + 10 || received === total) {
        reported = Math.floor(pct / 10) * 10;
        log(`  CRS progress ${pct}% (${(received / 1024).toFixed(0)}/${(total / 1024).toFixed(0)} KiB) at ${((Date.now() - tCrs) / 1000).toFixed(0)}s`);
      }
    }
  } else {
    throw new Error(`CRS range request returned HTTP ${first.status}`);
  }

  log(`  CRS: ${crsBytes.byteLength} B in ${((Date.now() - tCrs) / 1000).toFixed(1)}s (${(crsBytes.byteLength / 1024 / ((Date.now() - tCrs) / 1000)).toFixed(1)} KiB/s)`);
  if (total !== undefined && crsBytes.byteLength !== total) throw new Error(`CRS length mismatch: ${crsBytes.byteLength} vs ${total}`);

  const key = {
    publicKeyBytes: { id: String(pubSource.dataId), bytes: pubBytes },
    crsBytes: { id: String(crsSource.dataId), capacity: 2048, bytes: crsBytes },
    metadata: { relayerUrl, chainId },
    fromCache: false,
    meta: { fetchSeconds: (Date.now() - t0) / 1000 },
  };
  if (cachePrefix) {
    saveCachedFheKey(cachePrefix, key);
    log(`  FHE key cached at ${cachePrefix}.{json,pub,crs}`);
  }
  return key;
}

/** Strip the cache bookkeeping so the object is exactly FheEncryptionKeyBytes. */
export function asSdkKey(key) {
  return {
    publicKeyBytes: key.publicKeyBytes,
    crsBytes: key.crsBytes,
    metadata: key.metadata,
  };
}
