#!/usr/bin/env node
// Run a mixnet script in a fresh process, retrying only when the tunnel fails to come up.
//
// Why this exists: the smolmix wasm cannot be re-initialised inside one process (after
// disconnectMixTunnel it is unusable until the process restarts), and on the public mixnet a
// gateway or IPR connect sometimes times out before the tunnel is ready. So a failed setup is
// retried by starting the script again. Once the child prints the ready marker, a later failure
// is a real app failure and is never retried.
//
//   node scripts/nym/supervise.mjs [--attempts 8] [--setup-timeout 120] -- <script> [args...]
//
// Exit code is the child's exit code once the tunnel came up, or 1 if every attempt failed.

import { spawn } from 'node:child_process';

const argv = process.argv.slice(2);
function opt(name, fallback) {
  const i = argv.indexOf(`--${name}`);
  return i > -1 ? argv[i + 1] : fallback;
}
const attempts = Number(opt('attempts', '8'));
const setupTimeoutMs = Number(opt('setup-timeout', '120')) * 1000;
const sep = argv.indexOf('--');
if (sep < 0 || sep === argv.length - 1) {
  console.error('usage: node scripts/nym/supervise.mjs [--attempts 8] [--setup-timeout 120] -- <script> [args...]');
  process.exit(2);
}
const cmd = argv.slice(sep + 1);
if (cmd[0] === 'node') cmd.shift(); // allow writing the command as it is typed on the command line
const READY = /\[nym\] TUNNEL_READY/;
const stamp = () => new Date().toISOString().slice(11, 19);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function killTree(child) {
  if (!child.pid) return;
  if (process.platform === 'win32') {
    const k = spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
    k.on('error', () => {
      try {
        child.kill('SIGKILL');
      } catch {
        // already gone
      }
    });
  } else {
    try {
      child.kill('SIGKILL');
    } catch {
      // already gone
    }
  }
}

for (let attempt = 1; attempt <= attempts; attempt++) {
  console.log(`[supervise ${stamp()}] attempt ${attempt}/${attempts}: ${cmd.join(' ')}`);
  const outcome = await new Promise((resolve) => {
    const child = spawn(process.execPath, cmd, { stdio: ['ignore', 'pipe', 'pipe'], env: process.env });
    let ready = false;
    let settled = false;
    let outBuffer = '';
    const setupTimer = setTimeout(() => {
      if (ready || settled) return;
      console.log(`[supervise ${stamp()}] tunnel not ready after ${setupTimeoutMs / 1000}s; killing attempt ${attempt}`);
      killTree(child);
    }, setupTimeoutMs);
    const finish = (code, signal) => {
      if (settled) return;
      settled = true;
      clearTimeout(setupTimer);
      resolve({ code, signal, ready });
    };
    const scan = (text) => {
      if (ready) return;
      // The marker can be split across two stdout chunks; scan the tail of the accumulated text.
      outBuffer = (outBuffer + text).slice(-4096);
      if (READY.test(outBuffer)) {
        ready = true;
        clearTimeout(setupTimer);
      }
    };
    child.stdout.on('data', (d) => {
      process.stdout.write(d);
      scan(String(d));
    });
    child.stderr.on('data', (d) => {
      process.stderr.write(d);
    });
    child.on('error', (e) => {
      console.error(`[supervise] spawn error: ${e.message}`);
      finish(1, null);
    });
    child.on('close', (c, s) => finish(c, s));
  });
  if (outcome.ready) {
    console.log(`[supervise ${stamp()}] tunnel came up; child exit code ${outcome.code}`);
    process.exit(outcome.code ?? 1);
  }
  console.log(
    `[supervise ${stamp()}] attempt ${attempt} ended before the tunnel was ready (code=${outcome.code}, signal=${outcome.signal})`,
  );
  if (attempt < attempts) await sleep(3000);
}
console.error(`[supervise] all ${attempts} attempts ended before the tunnel was ready`);
process.exit(1);
