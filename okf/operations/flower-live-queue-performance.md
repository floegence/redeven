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

For ordinary sends, correlate the admission span and OpenAI Responses attempt by thread, turn and run. Debug admission timings cover host preparation, Floret admission and receipt bookkeeping. The generation attempt records its UTC start, successful request write, first HTTP response byte for SSE and first protocol event as elapsed milliseconds. A WebSocket write measures the generation frame. Compare frontend receipt, adapter write and first visible response separately. The workload owner samples idle state after returning the receipt and settles only the sampled lease. Large retained terminal output has a 4,000-byte automatic overview with the exact continuation range. Explicit reads retain their own page budget.

Foreground CPU and sustained tests must use viewer-scoped Service read
confirmations, not a constant read-status response. Record confirmations during
the measured workload. A presented revision advances only that viewer's
watermark, never beyond the presented content. Read permission and canonical
activity are checked through the point summary, not a full conversation view.

Freeze source/UI/qualifier identity. Use isolated production Service/SQLite, fake providers, published dependencies with `GOWORK=off`, and no user stores or credentials. Verify all canonical/rendered content, >=95% cadence/markers and cleanup of processes, subscribers and queues. Compare NDJSON/SSE separately. CPU 100% = one core; combined includes Electron. Allocations are cumulative; payload excludes framing/encryption.

The observed root or child tail requests one body chunk (16 KiB) of inline text per item, within Floret's aggregate window budget. Paging, protected selections and unobserved opens keep 1 KiB previews. Larger sources still use authorized offset reads. Compare the fixture's `body_requests` before and after sampling. Measure provider-to-DOM delay on calibrated monotonic clocks, including the calibration uncertainty in the upper bound.

`TestFlowerCPUQualification` and `qualify_flower_cpu.mjs` define fixture/setup flags. Compare a 520-turn queue or 100-turn recovery at 40 Hz (10 s warmup, 60 s sampling; original comparison 120 s); qualify child and 30 s idle separately. Request-history uses 100 turns/200 requests, a 16 KiB prompt, one tool per 40 updates at 40 Hz, 10 s warmup and 120 s sampling. Amplified reuse is not normal concurrency/fork evidence. Never reduce history or cadence or add durable caches to pass.

To qualify media retention against a large store, set `REDEVEN_CPU_MEDIA_PRESSURE=1` and `REDEVEN_CPU_COLD_STORE_MIB=8910` on the explicit CPU fixture. The [cold-history writer](../../internal/ai/flower_cpu_cold_store_test.go) opens a fresh database through published Floret, verifies each synthetic answer (0.5–4 MiB) against its thread view, and measures the closed SQLite file before the Service opens it. `setup.cold_store_bytes` excludes WAL, media and the separate 100-turn foreground seed. Compare generation with and without a sweep; record CPU windows, cadence, read receipts, canonical output, candidates retained during generation and time to drain after settlement. Store size is not bytes read. This workload represents unrelated large bodies, not a replica of an incident database or a visible renderer.

Navigation: >=70% short-detail P95 reduction, warm synchronous P95 <8 ms, feedback before commit. Match host/dependencies/workload/mode and retain every frame; separate backend/render/window/body/metadata costs. Real HTTP deep-scroll uses `TestServerFlowerHistoryScrollQualification` and the thread-open qualifier: 80 steps per direction, >8 KiB membership, idle checks every 10 gestures, no model/tool calls and verified cleanup. Service evidence alone cannot certify HTTP limits.

For matched retention samples, freeze a closed synthetic fixture database and its SHA-256. Supply `REDEVEN_CPU_SYNTHETIC_STORE_COPY` and `REDEVEN_CPU_SYNTHETIC_STORE_SHA256` with the cold size target. Each fresh destination verifies its private copy before opening it, then creates an independent foreground seed. Never point this fixture at user data. Do not compare early and late intervals of one growing tool loop to attribute a difference to maintenance.

# Boundaries

[Long-thread gate](flower-long-thread-gate.md) owns current fixed acceptance; older520/100-turn/multithread/soak workloads remain distinct. [Live delivery](../ui/flower-live-timeline.md), [streaming](../ui/flower-streaming-stability.md) and [storage](../ai/flower-storage-ownership-and-migrations.md) remain normative. Loopback timing proves no encrypted/model/network or arbitrary-content latency bound.

# Evidence

On M5 Pro (18 cores, 64 GiB, macOS arm64), v7.78.2 improved relative cost but failed absolute CPU and 576–618 ms tasks; v7.79.0 reuse also failed 201/218 ms tasks. v7.80.3 passed 100-turn root/child/idle after a child failure. v7.87.0 retained CPU failure, two live-to-sealed HTTP 500s and NDJSON disposal failure (cycle 30); separate SSE 30-minute/30-cycle soak passed. Chromium/Electron interaction passed, but unequal 500-message/60 Hz payloads invalidate CPU comparison. Real HTTP then fixed ~9 KiB rejection and verified 160 gestures/18 idle checks; earlier membership, geometry and broad-suite failures remain in Git.

`flower_cpu_qualification_test.go`, live/history/backpressure tests, qualify_flower_cpu.mjs and streaming browser fixtures retain reproducibility; Git/private records retain original identities/tables/failures.
