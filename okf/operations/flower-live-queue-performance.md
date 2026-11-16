---
type: Qualification Evidence
title: Flower streaming, request-history and navigation qualification
tags: [flower, performance, streaming, qualification]
lifecycle: active_evidence
reviewed_at: "2026-11-04"
---
# Summary

Published Floret owns canonical reads/source reuse; production Service and browser/Electron qualify queue, history and rendering together. Source identities, workload differences and failed absolute budgets remain attached to results. Relative CPU improvement and later passing runs never recertify earlier failures.

# Contract

Use isolated Service/SQLite, published dependencies/GOWORK=off, fake providers and frozen UI/backend/qualifier hashes. Verify all canonical/rendered prose/reasoning/code, >=95% cadence/markers and process/subscriber/queue cleanup. Never use user stores/credentials/threads. On recorded M5 Pro18-core/64GiB/macOSarm64, CPU100%=one core; combined includes Electron, allocations are cumulative, payload excludes framing/encryption. NDJSON/SSE scopes stay separate.

Build TestFlowerCPUQualification and `qualify_flower_cpu.mjs --build --dist=<ui>`. `REDEVEN_CPU_QUALIFICATION=1`, STATE/DIST/HISTORY_TURNS choose fresh fixtures. Queue samples:520-turn comparison or100-turn recovery at40Hz, `--fixture=<state>/fixture.json --seconds=60 --warmup=10 --threads=1 --hz=40 --candidate-gates --output=<sample>.json`; CHILD_DETAIL=1 plus --subagent/--full-cache adds child, --idle --seconds=30 adds idle. Historical comparison was120s. Request-history uses100turns/200requests,16384-byte prompt, tool every40updates,40Hz,warm10s/measure120s; SYSTEM_PROMPT_BYTES/TOOL_EVERY/RETAIN_SEED_SCOPE overrides amplify reuse only, not ordinary concurrency/forks. Timeout45m; --stop-samples=3. No dropped history/reduced cadence/second durable cache.

Navigation targets:short-detail P95 reduction>=70%,warm synchronous P95<8ms,feedback before commit. Compare identical hosts/dependencies/workloads/modes and separate backend/render/window/body/metadata costs. No arbitrary frame discard; validate private baselines. Run AI/history/cache/browser/storage-compatibility/host-type/localization checks. Real HTTP deep-scroll uses TestServerFlowerHistoryScrollQualification and thread-open qualifier with80steps on execution-deferred state, both directions, >8KiB membership and idle checks every10gestures; zero model/tool calls and cleanup. Service-only evidence cannot certify HTTP limits.

# Boundaries

[Long-thread gate](flower-long-thread-gate.md) owns current fixed acceptance; older520/100-turn/multithread/soak workloads remain distinct. [Live delivery](../ui/flower-live-timeline.md), [streaming](../ui/flower-streaming-stability.md) and [storage](../ai/flower-storage-ownership-and-migrations.md) remain normative. Loopback timing proves no encrypted/model/network or arbitrary-content latency bound.

# Evidence

October22 v7.78.2:520-turn content/relative gains passed, absolute CPU and576–618ms tasks failed. October23 v7.80.3:100-turn root/child/idle passed after retained child failure. October25 v7.87.0 retained CPU failure/two live→sealed HTTP500s; NDJSON disposal failed cycle30, later SSE30-minute/30-cycle soak passed separately. October26 Chromium/Electron interaction passed; unequal500-message/60Hz payloads invalidate equal-work CPU claims. v7.79.0 reuse improved reads/CPU/allocation but201/218ms tasks failed. Navigation repairs retained earlier membership/geometry/broad-suite failures; real HTTP fixed ~9KiB rejection and verified160gestures/18idle checks. Source/host/cold/warm/migration scopes stay separate.

`flower_cpu_qualification_test.go`, live/history/backpressure tests, qualify_flower_cpu.mjs and streaming browser fixtures retain reproducibility; Git/private records retain original identities/tables/failures.
