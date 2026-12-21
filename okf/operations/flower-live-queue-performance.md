---
type: Qualification Evidence
title: Redi streaming, request-history and navigation qualification
tags: [flower, performance, streaming, qualification]
lifecycle: active_evidence
reviewed_at: "2026-11-19"
---
# Summary

Compare canonical completeness, delivery and interaction on matching Service, published Floret and browser/Electron builds. Record workload differences and failed absolute budgets. Separate 520/100-turn, multithread and soak criteria. Growing loops confound maintenance.

# Contract

Freeze source/UI/qualifier. Isolate Service/SQLite with published deps (`GOWORK=off`) and fake providers. Match canonical/rendered content, ≥95% cadence/markers and clean processes, subscribers and queues. Separate NDJSON/SSE.

Time each send/Responses thread/turn/run at preparation, Floret admission, receipt, UTC attempt start, successful write (WebSocket frame), first SSE byte/event, frontend receipt, adapter write and display. Bound provider-to-DOM latency with monotonic clock uncertainty. Settle only the idle lease sampled after receipt. Confirm presented revisions against read rights and canonical summary.

Budget explicit reads separately from automatic terminal overview (4,000 bytes plus continuation). Compare `body_requests` for observed root/child tails (16 KiB/item within Floret budget) vs paging, protected selections and unobserved opens (1 KiB previews). Larger bodies require authorized offsets.

- `TestFlowerCPUQualification` / `qualify_flower_cpu.mjs` use 40 Hz after 10 s warmup. Sample queue/recovery 60 s (original 120 s), child and 30 s idle separately. Request-history samples 120 s with 100 turns/200 requests, 16 KiB prompt and one tool/40 updates. Separate reuse, concurrency and forks.
- Set `REDEVEN_CPU_MEDIA_PRESSURE=1` and `REDEVEN_CPU_COLD_STORE_MIB=8910`. [Writer](../../internal/ai/flower_cpu_cold_store_test.go) checks 0.5–4 MiB synthetic answers/thread. `setup.cold_store_bytes` counts closed pre-Service SQLite only. Verify private `REDEVEN_CPU_SYNTHETIC_STORE_COPY` against `REDEVEN_CPU_SYNTHETIC_STORE_SHA256` per independent 100-turn foreground. Pair sweep on/off windows, cadence, receipts, results, candidates and drain.
- Match host/deps/workload/mode. Target ≥70% short-detail P95 reduction, warm synchronous P95 <8 ms and precommit feedback. Attribute backend/render/window/body/metadata per frame. Use `TestServerFlowerHistoryScrollQualification` and HTTP thread-open for 80 steps each way, >8 KiB membership, idle checks every 10 gestures and zero model/tool calls.

# Boundaries

CPU 100% = one core. Combined includes Electron. Report cumulative allocations and unframed plaintext bytes. Exclude user data, credentials, reduced loads and durable caches. Synthetic stores measure storage. Service omits HTTP limits. Loopback excludes encrypted, remote and model latency.

[Gate](flower-long-thread-gate.md) · [Delivery](../ui/flower-live-timeline.md) · [Streaming](../ui/flower-streaming-stability.md) · [Storage](../ai/flower-storage-ownership-and-migrations.md)

# Evidence

M5 Pro, 18 cores, 64 GiB, macOS arm64. v7.78.2 reduced cost but failed CPU and 576–618 ms tasks. v7.79.0 failed 201/218 ms tasks. v7.80.3 passed 100-turn root/child/idle after child failure. v7.87.0 failed CPU, two HTTP 500s and NDJSON disposal at cycle 30. SSE 30-minute/30-cycle soak passed.

Chromium/Electron interaction passed. Unequal 500-message/60 Hz loads preclude CPU comparison. HTTP fixed ~9 KiB rejection and passed 160 gestures/18 idle checks. See `flower_cpu_qualification_test.go`, streaming fixtures and Git/private failure tables.
