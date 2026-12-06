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

Correlate ordinary-send admission and OpenAI Responses attempt by thread/turn/run. Record host preparation, Floret admission and receipt bookkeeping separately from attempt UTC start, successful request write, SSE first HTTP byte and first protocol event. WebSocket write measures the generation frame. Compare frontend receipt, adapter write and first visible response. Sample the idle lease after receipt and settle that lease only. Automatic terminal overview is 4,000 bytes with an exact continuation range. Explicit reads have separate budgets.

Freeze source/UI/qualifier identity. Use isolated real Service/SQLite, fake providers and published dependencies with `GOWORK=off`. Verify canonical and rendered content, ≥95% cadence/markers and cleanup of processes, subscribers and queues. Measure NDJSON/SSE separately. CPU 100% is one core, combined includes Electron. Allocations are cumulative, payload excludes framing/encryption. Foreground samples exercise real viewer-scoped confirmations checked against read permission and canonical point summary. Record advances for presented revisions only.

Observed root/child tails request 16 KiB inline per item within Floret's aggregate budget. Paging, protected selections and unobserved opens use 1 KiB previews. Compare `body_requests` around the sample. Calibrate monotonic provider-to-DOM timing and include uncertainty in its upper bound.

`TestFlowerCPUQualification` and `qualify_flower_cpu.mjs` run a 520-turn queue or 100-turn recovery at 40 Hz with 10 s warmup and 60 s sampling (original comparison 120 s). Qualify child and 30 s idle separately. Request-history uses 100 turns/200 requests, 16 KiB prompt and a tool per 40 updates at 40 Hz, 10 s warmup/120 s sampling. Amplified reuse measures a different load from concurrency or forks.

For large-store retention set `REDEVEN_CPU_MEDIA_PRESSURE=1` and `REDEVEN_CPU_COLD_STORE_MIB=8910`. The published writer verifies synthetic 0.5–4 MiB answers through each thread view. `setup.cold_store_bytes` measures closed SQLite before Service startup, excluding WAL, media and separate 100-turn foreground seed. Supply the sealed synthetic DB via `REDEVEN_CPU_SYNTHETIC_STORE_COPY` and `REDEVEN_CPU_SYNTHETIC_STORE_SHA256`. Each sample verifies a private copy and prepares an independent foreground seed. Compare matched sweeps on/off for CPU windows, cadence, receipts, canonical results, retained candidates and post-settlement drain. Size measures storage, not I/O. [Cold-history writer](../../internal/ai/flower_cpu_cold_store_test.go)

Navigation targets ≥70% short-detail P95 reduction, warm synchronous P95 <8 ms and feedback before commit. Match host/dependencies/workload/mode, capture all frames and attribute backend, render, window, body and metadata costs. Real HTTP deep scroll uses `TestServerFlowerHistoryScrollQualification` and the thread-open qualifier, 80 steps per direction, >8 KiB membership and idle checks every 10 gestures. Verify cleanup and zero model/tool calls.

# Boundaries

Keep user data and credentials out. Do not reduce history or cadence or add a durable cache to pass. Larger bodies require authorized offset reads. Do not attribute early/late differences in one growing loop to maintenance. Synthetic cold-store results measure neither an incident database nor a renderer. Service-only checks cannot certify HTTP limits; loopback latency does not bound encrypted, remote or model traffic.

The 520/100-turn, multithread and soak workloads have distinct acceptance criteria. Loopback measures the synthetic workload. [Fixed qualification](flower-long-thread-gate.md) · [Live delivery](../ui/flower-live-timeline.md) · [Streaming](../ui/flower-streaming-stability.md) · [Storage](../ai/flower-storage-ownership-and-migrations.md)

# Evidence

On M5 Pro (18 cores, 64 GiB, macOS arm64), v7.78.2 improved relative cost but failed absolute CPU and 576–618 ms tasks; v7.79.0 reuse also failed 201/218 ms tasks. v7.80.3 passed 100-turn root/child/idle after a child failure. v7.87.0 retained CPU failure, two live-to-sealed HTTP 500s and NDJSON disposal failure (cycle 30); separate SSE 30-minute/30-cycle soak passed. Chromium/Electron interaction passed, but unequal 500-message/60 Hz payloads invalidate CPU comparison. Real HTTP then fixed ~9 KiB rejection and verified 160 gestures/18 idle checks; earlier membership, geometry and broad-suite failures remain in Git.

`flower_cpu_qualification_test.go`, live/history/backpressure tests, qualify_flower_cpu.mjs and streaming browser fixtures retain reproducibility; Git/private records retain original identities/tables/failures.
