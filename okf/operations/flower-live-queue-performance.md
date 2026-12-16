---
type: Qualification Evidence
title: Flower streaming, request-history and navigation qualification
tags: [flower, performance, streaming, qualification]
lifecycle: active_evidence
reviewed_at: "2026-11-19"
---
# Summary

Qualify published Floret queue, history and rendering together with the production Service and browser/Electron. Compare canonical completeness, delivery cadence and interactive response in source-matched runs. Preserve workload differences and failed absolute budgets alongside relative gains.

# Contract

Correlate ordinary sends and Responses by thread/turn/run. Time host preparation, Floret admission, receipt bookkeeping, attempt UTC start, successful write (WebSocket generation frame), SSE first HTTP byte and protocol event separately. Compare frontend receipt, adapter write and visible response. Sample idle lease after receipt and settle only that lease. Automatic terminal overview returns 4,000 bytes with exact continuation. Budget explicit reads separately.

Freeze source/UI/qualifier. Use isolated Service/SQLite, fake providers and published deps under `GOWORK=off`. Verify canonical/rendered content, ≥95% cadence/markers and process/subscriber/queue cleanup. Separate NDJSON/SSE. CPU 100% equals one core, combined includes Electron. Report cumulative allocations and payload excluding framing/encryption. Advance viewer confirmations only for presented revisions against read permission and canonical point summary.

Observed root/child tails request 16 KiB/item within Floret aggregate budget. Paging, protected selections and unobserved opens use 1 KiB previews. Compare `body_requests` before/after. Include calibration uncertainty in monotonic provider-to-DOM upper bound.

- `TestFlowerCPUQualification` and `qualify_flower_cpu.mjs` use 520-turn queue or 100-turn recovery at 40 Hz, 10 s warmup and 60 s sample (original 120 s). Separate child and 30 s idle. Request-history uses 100 turns/200 requests, 16 KiB prompt, one tool per 40 updates at 40 Hz, 10 s warmup and 120 s sample. Distinguish amplified reuse, concurrency and forks.
- Set `REDEVEN_CPU_MEDIA_PRESSURE=1` and `REDEVEN_CPU_COLD_STORE_MIB=8910`. [Published writer](../../internal/ai/flower_cpu_cold_store_test.go) verifies 0.5–4 MiB synthetic answers per thread view. `setup.cold_store_bytes` counts closed pre-Service SQLite excluding WAL/media/foreground. Verify private `REDEVEN_CPU_SYNTHETIC_STORE_COPY` against `REDEVEN_CPU_SYNTHETIC_STORE_SHA256` per sample with independent 100-turn foreground. Match sweep on/off CPU windows, cadence, receipts, canonical results, candidates and drain.
- Target ≥70% short-detail P95 reduction, warm synchronous P95 <8 ms and precommit feedback. Match host/deps/workload/mode. Attribute all frames to backend, render, window, body and metadata. Run `TestServerFlowerHistoryScrollQualification` and thread-open over HTTP for 80 steps each way, >8 KiB membership and idle checks every 10 gestures. Verify cleanup and zero model/tool calls.

# Boundaries

Exclude user data, credentials, reduced workloads and durable cache shortcuts. Require authorized offset reads for larger bodies. Separate 520/100-turn, multithread and soak criteria. Growing-loop differences cannot isolate maintenance. Synthetic stores measure storage only. Service tests omit HTTP limits. Loopback excludes encrypted, remote and model latency.

[Fixed qualification](flower-long-thread-gate.md) · [Live delivery](../ui/flower-live-timeline.md) · [Streaming](../ui/flower-streaming-stability.md) · [Storage](../ai/flower-storage-ownership-and-migrations.md)

# Evidence

On M5 Pro (18 cores, 64 GiB, macOS arm64), v7.78.2 improved relative cost but failed absolute CPU and 576–618 ms tasks; v7.79.0 reuse also failed 201/218 ms tasks. v7.80.3 passed 100-turn root/child/idle after a child failure. v7.87.0 retained CPU failure, two live-to-sealed HTTP 500s and NDJSON disposal failure (cycle 30); separate SSE 30-minute/30-cycle soak passed. Chromium/Electron interaction passed, but unequal 500-message/60 Hz payloads invalidate CPU comparison. Real HTTP then fixed ~9 KiB rejection and verified 160 gestures/18 idle checks; earlier membership, geometry and broad-suite failures remain in Git.

`flower_cpu_qualification_test.go`, live/history/backpressure tests, qualify_flower_cpu.mjs and streaming browser fixtures retain reproducibility; Git/private records retain original identities/tables/failures.
