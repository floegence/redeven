---
type: Validation Report
title: ReDevPlugin 3.15 performance qualification
tags: [plugins, performance, runtime, validation]
lifecycle: active_evidence
reviewed_at: "2026-11-04"
---
# Summary

ReDevPlugin 3.15.0 improved warm execution. Redeven defers unopened placements and retains opened documents. Cold starts and deferred activation cost more. Results apply to these workloads only, with native Desktop I/O qualification still incomplete.

# Contract

Follow [host admission](../architecture/redevplugin-boundary.md) and [recovery](../architecture/redevplugin-surface-recovery.md). Use published Go/npm/Rust, Rust 1.98.0/Wasmtime 50 and exact executable-memory exception. Deferral neither reuses frames nor caps concurrency. Upload Blobs remain resident despite ≤2 MiB reads.

# Evidence

November 3, macOS ARM64, Node 26.7.0, Go 1.27.3. Both builds used 3.15.0/Floe 0.87.2. Baseline `2433435341c55aa34013de78c1ab023277d96639`. Fifteen alternating fresh-browser pairs/scenario, 60 trials, 10,000 bootstrap samples.

| Measure (ms unless noted) | Baseline → candidate |
|---|---|
|One ready|132.4→57.5 (2.315×, 95% CI 2.167–2.371)|
|Tree RSS incl. shared pages|867.59→105.86 MiB (10→1 frames)|
|Deferred activation|0.1→49.1 (P95 53.99)|
|Ten visible frames|134.3→133.8|
|Fresh Worker/state|335.68→504.05 (1 s budget)|
|First call excluding setup|6.05→4.39|
|Install/grant/prewarm|78.49→186.86|
|64 KV / six-statement transaction|225.5→4.55 / 48.15→8.15 (values/rollback intact)|

Cold pairs used identical 3.14 echo bytes, fresh process/state and warm OS cache. Ten-round C4/C8 P95 fell from 7.721/15.530 to 4.165/7.662 ms, throughput rose from 765/735 to 1751/1662 rps. Thirty-minute cleanup, 1/32 MiB reads and Linux protocol passed.

Monokai hover contrast improved 4.3187→4.6178 (target 4.5). TCP revoke returned unknown after close. 3.15.1 failed fuel/deadline. Test-only 3.15.2 failed 0.1 CPU, then passed ten corrected runs, 186 Linux tests and 13 stages (64 revoke ACKs, P95 1 ms vs 500 ms). Native downstream retest pending. CI 41724816794/release 41724964932 attempt 2 retain npm 404. Reports in Git and task `01a1a274-ecbc-7370-8ebf-e111bf8adee9`.

# Boundaries

Worker baseline changed. No paired memory, leak, SLA, full Memos bootstrap, new WASI/storage authority or push/gate claims.
