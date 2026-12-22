#!/usr/bin/env node
// Source-IP comparison: the same echo request, direct vs through the Nym mixnet.
//   node scripts/nym/echo-ip.mjs [--save]
// Brings the tunnel up through enterMixnetApp (prints [nym] TUNNEL_READY, arms the bypass
// detector, fail-closed fetch) and writes evidence/nym/ip-diff.txt with --save.

import { mkdirSync, writeFileSync } from 'node:fs';

import { ALLOWED_HOSTS, enterMixnetApp } from './transport.mjs';

const SAVE = process.argv.includes('--save');
const ECHOES = [
  { name: 'api.ipify.org', url: 'https://api.ipify.org?format=json' },
  { name: 'ifconfig.me', url: 'https://ifconfig.me/ip' },
];
const IPV4 = /^(?:\d{1,3}\.){3}\d{1,3}$/;
const IPV6 = /^[0-9a-fA-F:]{2,45}$/;

const lines = [];
const log = (s = '') => {
  console.log(s);
  lines.push(s);
};

function parseIp(echo, text) {
  const raw = text.trim();
  try {
    const ip = echo.url.includes('ipify') ? JSON.parse(raw).ip : raw;
    if (typeof ip !== 'string') return null;
    const value = ip.trim();
    return IPV4.test(value) || (value.includes(':') && IPV6.test(value)) ? value : null;
  } catch {
    return null;
  }
}

log(`# Source-IP diff (${new Date().toISOString()})`);
log('');

// ── direct (before the detector and tunnel exist) ────────────────────────────
const direct = {};
for (const echo of ECHOES) {
  const t = Date.now();
  try {
    const r = await fetch(echo.url, { signal: AbortSignal.timeout(20_000) });
    const text = (await r.text()).trim();
    const ip = r.status === 200 ? parseIp(echo, text) : null;
    if (!ip) throw new Error(`HTTP ${r.status}, no valid IP in response`);
    direct[echo.name] = ip;
    log(`direct  ${echo.name.padEnd(14)} HTTP ${r.status}  ${Date.now() - t}ms  ip=${ip}  raw=${text}`);
  } catch (e) {
    log(`direct  ${echo.name.padEnd(14)} ERROR ${e.message}`);
  }
}

// ── mixnet (guarded app-phase fetch, all traffic through the tunnel) ─────────
log('');
const app = await enterMixnetApp({
  allowHosts: [...ALLOWED_HOSTS, ...ECHOES.map((e) => new URL(e.url).hostname)],
  quiet: true,
});
log(`mixnet tunnel ready in ${app.setupSeconds.toFixed(1)}s`);
log('');

const viaMix = {};
for (const echo of ECHOES) {
  // One sample per echo, with a single retry: a freshly built tunnel occasionally picks a slow
  // gateway and the first request times out.
  for (let attempt = 1; attempt <= 2; attempt++) {
    const t = Date.now();
    try {
      const r = await app.fetch(echo.url, { signal: AbortSignal.timeout(60_000) });
      const text = (await r.text()).trim();
      const ip = r.status === 200 ? parseIp(echo, text) : null;
      if (!ip) throw new Error(`HTTP ${r.status}, no valid IP in response`);
      viaMix[echo.name] = ip;
      log(`mixnet  ${echo.name.padEnd(14)} HTTP ${r.status}  ${Date.now() - t}ms  attempt=${attempt}  ip=${ip}  raw=${text}`);
      break;
    } catch (e) {
      log(`mixnet  ${echo.name.padEnd(14)} ERROR attempt=${attempt} ${Date.now() - t}ms ${e.message}`);
    }
  }
}

const summary = await app.close();
log('');
const pairs = ECHOES.map((e) => ({ name: e.name, direct: direct[e.name], mixnet: viaMix[e.name] }));
for (const p of pairs) log(`${p.name.padEnd(14)} direct=${p.direct ?? 'n/a'}  mixnet=${p.mixnet ?? 'n/a'}`);
log(`direct source IP(s): ${[...new Set(Object.values(direct))].join(', ') || 'n/a'}`);
log(`mixnet exit IP(s):   ${[...new Set(Object.values(viaMix))].join(', ') || 'n/a'}`);
const compared = pairs.filter((p) => p.direct && p.mixnet);
const changed = compared.length === ECHOES.length && compared.every((p) => p.direct !== p.mixnet);
log(`changed: ${changed ? 'YES' : 'NO'} (${compared.length}/${ECHOES.length} services compared)`);
log(`bypass detector: ${summary.bypasses === 0 ? 'CLEAN (0 bypasses)' : 'FAILED'} | mixnet calls: ${app.calls.length}`);

if (SAVE) {
  mkdirSync('evidence/nym', { recursive: true });
  writeFileSync('evidence/nym/ip-diff.txt', lines.join('\n') + '\n');
  console.log('\nsaved evidence/nym/ip-diff.txt');
}
process.exit(changed && summary.bypasses === 0 ? 0 : 1);
