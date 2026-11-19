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

[Host boundary](../architecture/redevplugin-boundary.md) and [recovery](../architecture/redevplugin-surface-recovery.md) own admission and lifecycle. Use coordinated Go/npm/Rust without overlays, Rust 1.98.0/Wasmtime 50 and the exact executable-memory exception. Deferral is neither frame reuse nor a concurrency cap. Resident upload Blobs preclude bounded-memory claims even with <=2 MiB resource reads.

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

Cold pairs used identical 3.14 echo bytes, fresh process/state and warm OS cache. Ten-round C4/C8 P95: 7.721/15.530 to 4.165/7.662 ms; throughput: 765/735 to 1751/1662 rps. Thirty-minute cleanup passed but the changed Worker baseline invalidates paired memory claims. Exact 1/32 MiB reads and Linux private protocol checks passed; signed native Worker execution is not full I/O.

Monokai initially failed 4.5 (4.3187); released fix passed at 4.6178 hover. TCP revoke returned unknown after closure; 3.15.1 then failed fuel/deadline. Test-only 3.15.2 retained the original 0.1 CPU failure and passed ten corrected runs, 186 Linux tests and 13 stages (64 revoke ACKs: P95 1 ms vs. 500 ms). Downstream/public native requalification remains pending for that record. CI 41724816794/release 41724964932 attempt 2 retain npm 404. Git and task `01a1a274-ecbc-7370-8ebf-e111bf8adee9` retain full reports.

# Boundaries

RSS/endurance does not prove leak freedom; no editor/network SLA, complete Memos bootstrap or new WASI/storage authority follows. Local delivery excluded push/gate and retained unpublished history.
