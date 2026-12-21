#!/usr/bin/env node
// Source-IP comparison: the same echo request, direct vs through the Nym mixnet.
//   node scripts/nym/echo-ip.mjs
// Writes the raw results to evidence/nym/ip-diff.txt when run with `--save`.

import { mkdirSync, writeFileSync } from 'node:fs';

const SAVE = process.argv.includes('--save');
const ECHOES = [
  { name: 'api.ipify.org', url: 'https://api.ipify.org?format=json' },
  { name: 'ifconfig.me', url: 'https://ifconfig.me/ip' },
];

const lines = [];
const log = (s = '') => {
  console.log(s);
  lines.push(s);
};

log(`# Source-IP diff (${new Date().toISOString()})`);
log('');

// ── direct ───────────────────────────────────────────────────────────────────
const direct = [];
for (const echo of ECHOES) {
  const t = Date.now();
  try {
    const r = await fetch(echo.url, { signal: AbortSignal.timeout(20_000) });
    const text = (await r.text()).trim();
    const ip = echo.url.includes('ipify') ? JSON.parse(text).ip : text;
    direct.push(ip);
    log(`direct  ${echo.name.padEnd(14)} HTTP ${r.status}  ${Date.now() - t}ms  ip=${ip}  raw=${text}`);
  } catch (e) {
    log(`direct  ${echo.name.padEnd(14)} ERROR ${e.message}`);
  }
}

// ── mixnet ───────────────────────────────────────────────────────────────────
const mix = await import('@nymproject/mix-fetch');
const tSetup = Date.now();
await mix.setupMixTunnel();
const setupMs = Date.now() - tSetup;
log('');
log(`mixnet tunnel ready in ${(setupMs / 1000).toFixed(1)}s`);
log('');

const viaMix = [];
for (const echo of ECHOES) {
  // One sample per echo, with a single retry: a freshly built tunnel occasionally picks a slow
  // gateway and the first request times out.
  for (let attempt = 1; attempt <= 2; attempt++) {
    const t = Date.now();
    try {
      const r = await mix.mixFetch(echo.url, { signal: AbortSignal.timeout(60_000) });
      const text = (await r.text()).trim();
      const ip = echo.url.includes('ipify') ? JSON.parse(text).ip : text;
      viaMix.push(ip);
      log(`mixnet  ${echo.name.padEnd(14)} HTTP ${r.status}  ${Date.now() - t}ms  attempt=${attempt}  ip=${ip}  raw=${text}`);
      break;
    } catch (e) {
      log(`mixnet  ${echo.name.padEnd(14)} ERROR attempt=${attempt} ${Date.now() - t}ms ${e.message}`);
    }
  }
}

log('');
const d = [...new Set(direct)].join(', ');
const m = [...new Set(viaMix)].join(', ');
log(`direct source IP(s): ${d}`);
log(`mixnet exit IP(s):   ${m}`);
log(`changed: ${d.length > 0 && m.length > 0 && d !== m ? 'YES' : 'NO'}`);

await mix.disconnectMixTunnel().catch(() => {});
if (SAVE) {
  mkdirSync('evidence/nym', { recursive: true });
  writeFileSync('evidence/nym/ip-diff.txt', lines.join('\n') + '\n');
  console.log('\nsaved evidence/nym/ip-diff.txt');
}
process.exit(0);
