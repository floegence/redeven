---
type: Qualification Record
title: LAN C05 comparison, preparation and experiment decisions
tags: [desktop, performance, experiments]
lifecycle: active_evidence
reviewed_at: "2026-11-04"
---
# Summary

Published six-frame Linux delivery retains all three paired RustDesk outcomes, source-input audits and adverse trials. One favorable round does not prove parity or identify a cause. Immutable candidate and fixture identities constrain retries, with published compatibility and real performance qualification kept distinct.

# Contract

## Measured outcomes
Keep all complete pairs, source/fixture identity, input/presentation counts and exclusions. Retry only a named repair or hypothesis, varying one factor. CPU is percent of one core; report whole-tree and incremental Viewer costs separately.

| Motion pair/product | Host CPU % | Host RSS P95 MiB | Client CPU % | Client RSS/footprint P95 MiB | LAN send Mbps |
| --- | --- | --- | --- | --- | --- |
| 1 RustDesk | 189.08 | 499.25 | 45.62 | 294.58/521.52 | 3.598 |
| 1 Redeven | 115.99 | 492.91 | 28.59 | 1177.39/1299.62 | 3.722 |
| 2 RustDesk | 249.72 | 521.05 | 44.39 | 305.11/523.28 | 4.205 |
| 2 Redeven | 130.67 | 500.29 | 32.78 | 1186.47/1424.26 | 4.799 |
| 3 RustDesk | 255.61 | 515.49 | 42.40 | 290.31/514.64 | 4.371 |
| 3 Redeven | 130.33 | 494.18 | 30.26 | 1206.30/1433.51 | 4.908 |

Published v0.22.48 negotiates six frames on Linux, keeps four for legacy/macOS and does not add Windows physical capture. Explain tails with clock-bounded capture, encode, write, transport, decode and paint evidence. Outbound stalls alone cannot identify the cause.

## Published preparation
Bound motion samplers at 300 s and use two 50-click batches (C04 timeout). Reboot resets fixture identity; do not reuse stale credentials/geometry or pool pre/post-reboot intervals. Restore the SHA-verified published service after diagnostics.

## Experiment decisions
C01 is historical counterevidence. C02 receipt batching has no production benefit; C03 exhausted-window timer is rejected. C04 supports optional Linux six-frame throughput, not parity, recovery or causality. Git retains older procedures; C05 owns current outcomes.

## Comparison criteria
Official baseline: RustDesk `1.5.0`, source `fada664df7a294d1d1a9ca3e7cd3637069122f17`. Three paired alternating rounds retain physical output, resolution, refresh, content viewport and delivered detail quality, with one measured Viewer at a time.

# Boundaries

Missing source input invalidates ordinal latency association; missing presentation after complete input is adverse. Cross-time evidence does not prove causality. Release/compatibility passes certify no LAN, other-platform, hardware-decode or photon latency claim. Performance never waives security, authorization, input, ordering or recovery.

# Evidence

Three rounds: v0.22.48 averaged 46.21 FPS versus RustDesk 32.54, with worse pooled P95 (310.60 vs. 207.59 ms) and nine vs. three >250 ms gaps. Round three reached 53.04 FPS; round one remains adverse. No parity, repeatability or stability claim.

Same post-reboot physical 1920x1280/60 Hz scene v8, ~1020x680 content windows. Exclude but retain the operator-interrupted motion attempt and initial capability-refresh failure. Proxy/SumDB and release 38721381321 verify v0.22.48.

Consumer `20bc99cb46938f3349555e9a91b5e66b1497bb0d` used published dependencies. Private evidence: `redeven-lan-performance-20261014/published-c05-20261015`, with C05 under `B/published-v48-paired` and separate C04 under `B/window-c04`. Git retains the artifact index and per-round tables.
