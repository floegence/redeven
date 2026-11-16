---
type: Validation Report
title: ReDevPlugin 3.15 performance qualification
tags: [plugins, performance, runtime, validation]
lifecycle: active_evidence
reviewed_at: "2026-11-04"
---
# Summary

Published ReDevPlugin3.15.0 improved measured warm execution; Redeven defers unopened placements while retaining opened documents. Results are source/workload-specific, with cold costs, adverse runs and incomplete native qualification preserved. They establish neither universal SLA nor complete Desktop I/O acceptance.

# Contract

[Host boundary](../architecture/redevplugin-boundary.md) and [recovery](../architecture/redevplugin-surface-recovery.md) own authority/lifecycle. Consume coordinated Go/npm/Rust without overlays; Rust1.98.0/Wasmtime50 and exact hardened executable-memory exception are required. First open captures context/revision; close-before-open prevents delayed admission. Hide never cancels accepted work/replays uncertainty/reuses revoked authority. Deferral is not frame reuse/concurrency cap. Resident upload Blobs preclude bounded-memory claims; resource reads remain <=2MiB chunks.

# Evidence

November3 macOSARM64/Node26.7.0/Go1.27.3; baseline2433435341c55aa34013de78c1ab023277d96639, both published3.15.0/Floe0.87.2. Fifteen alternating fresh-browser pairs/scenario,60trials,10000bootstrap samples:

| Measure | Baseline → candidate |
| --- | --- |
| One placement ready |132.4→57.5ms;2.315x,95%CI2.167–2.371|
| Incremental tree RSS |867.59→105.86MiB;ten→one frames,shared pages counted|
| Deferred activation |0.1→49.1ms;candidateP95 53.99|
| Ten visible |134.3→133.8ms,independent frames|
| Fresh Worker/state |335.68→504.05ms;declared1s budget|
| First call (no setup) |6.05→4.39ms|
| Install/grant/prewarm |78.49→186.86ms|
| 64KV batch / six-statement transaction |225.5→4.55ms /48.15→8.15ms;values/rollback retained|

Cold paired guests used identical3.14echo bytes/fresh process/state/warm OS cache. Upstream ten-round C4/C8 P95 7.721/15.530→4.165/7.662ms,throughput765/735→1751/1662rps; immutable release evidence retains implementation/qualification hashes. Independent30-minute browser/Worker endurance passed cleanup/expected rejects, but differing Worker baseline invalidates paired memory claims. Exact1/32MiB resource reads and Linux private HTTP/WS/TCP/UDP checks passed within their scopes. Native Desktop signed Worker execution is not full I/O.

Original Monokai contrast4.3187 failed4.5; later released repair measured4.6178hover and passed theme/browser suites. TCP revoke originally returned unknown after closure;3.15.1 then failed fuel/deadline interaction. Test-only3.15.2 correction retained original0.1CPU failure and passed ten corrected runs/186Linux tests/13stages,64revoke ACK P95 1ms versus500ms. Downstream/public native requalification remained pending. CI41724816794/release41724964932 attempt2 retain npm404. Task01a1a274-ecbc-7370-8ebf-e111bf8adee9 and Git retain raw reports/source-specific timings.

# Boundaries

RSS/endurance does not prove leak freedom; no editor/network SLA, complete Memos bootstrap or new WASI/storage authority follows. Local delivery excluded push/gate and retained unpublished history.
