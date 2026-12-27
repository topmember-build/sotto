# Latency report: direct vs Nym mixnet

_Generated 2026-12-22T06:44:18.613Z by `node scripts/nym/latency.mjs --save`_

# Latency: direct vs Nym mixnet (2026-12-22, 5 runs per cell)

Tunnel setup: 11.1 s (once per process). Bypass detector: clean.
Mixnet calls during this run: 32. Setup endpoints: 185.246.188.218:9001, 92.39.63.14:443.

| Flow            | Direct median | Direct p95 | Mixnet median | Mixnet p95 | Ratio (median) |
| --------------- | ------------: | ---------: | ------------: | ---------: | -------------: |
| rpc-read        |        245 ms |    1388 ms |       1029 ms |   14569 ms |           4.2x |
| relayer-decrypt |       3461 ms |    4680 ms |       5131 ms |   14961 ms |           1.5x |
| tx-submit       |       1227 ms |    4816 ms |       1883 ms |    8449 ms |           1.5x |

- **rpc-read** direct ms: [1388, 270, 239, 245, 233] | mixnet ms: [14569, 893, 1052, 901, 1029]
- **relayer-decrypt** direct ms: [4680, 2883, 4298, 3461, 2762] | mixnet ms: [14961, 4707, 4856, 5131, 11105]
- **tx-submit** direct ms: [1471, 1227, 1166, 1198, 4816] | mixnet ms: [8449, 1844, 1883, 1996, 1861]
