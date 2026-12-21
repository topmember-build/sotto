# Latency report: direct vs Nym mixnet

_Generated 2026-12-21T06:57:56.826Z by `node scripts/nym/latency.mjs --save`_


# Latency: direct vs Nym mixnet (2026-12-21, 5 runs per cell)

Tunnel setup: 9.6 s (once per process). Bypass detector: clean.
Mixnet calls during this run: 38. Setup endpoints: 185.191.239.195:9001, 92.39.63.14:443.

| Flow | Direct median | Direct p95 | Mixnet median | Mixnet p95 | Ratio (median) |
|---|---:|---:|---:|---:|---:|
| rpc-read | 244 ms | 1097 ms | 1075 ms | 11346 ms | 4.4x |
| relayer-decrypt | 2781 ms | 4481 ms | 4593 ms | 10692 ms | 1.7x |
| tx-submit | 1289 ms | 5570 ms | 6142 ms | 20013 ms | 4.8x |

- **rpc-read** direct ms: [1097, 277, 244, 235, 226] | mixnet ms: [11346, 607, 816, 1241, 1075]
- **relayer-decrypt** direct ms: [4481, 2774, 2801, 2781, 2777] | mixnet ms: [10692, 4255, 4593, 4670, 4514]
- **tx-submit** direct ms: [5570, 1286, 1282, 5293, 1289] | mixnet ms: [2613, 6142, 15778, 20013, 3658]
