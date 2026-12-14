---
type: Validation Contract
title: Flower explicit long-thread qualification
tags: [flower, performance, correctness, gates]
lifecycle: contract
reviewed_at: "2026-12-13"
---
# Summary

Flower qualification requires complete conversations, responsive interaction and supervised cleanup. Record clean source identity, tools, published dependencies and metrics; product/dependency changes invalidate timing. Policy-only edits may cite unchanged-product evidence with its original identity. Explicit long-thread acceptance remains separate from commit, integration and CI gates.

# Contract

## Execution

`node scripts/check_flower_long_thread.mjs --fast` runs regressions. Full qualification adds switch and sustained runs in visible, composited Electron, with production throttling, frozen Desktop/Env deps, temporary profile, mock keychain and basic password store. Fail on interruption, missing tests/tools/artifacts, nonzero exit or unverified cleanup. Keep the 110 ms/21 commits/s negative case and profile-exclusion test.

Use the published writer. Switch can mount read-only `REDEVEN_SWITCH_PUBLISHED_FIXTURE` (`writer.json` with module/version/Go checksum, plus `ai/`); verify sorted file digest, profile and counts on private copy. Sustained can load `REDEVEN_CPU_HISTORY_PREFIX` (`flower-cpu-history-v1`): `seed.json` binds thread, turn count and SHA-256 of checkpointed settings/fence/catalog/member DBs. Verify in empty private state and check completed turns through Floret. Prepare owned scratch; report reuse and admit remainder. Same deadlines, workloads and budgets with or without seeds.

## Correctness and sustained work

Real Service + published Floret + fake provider. Verify 500 canonical turns/1,000 messages/1,000 tools. Generate another turn ≥600 s at 80 updates/s, one tool per 60 updates, initial 32 KiB and mixed prose/reasoning/Markdown. Export canonical terminal result **before** awaiting UI. Inspect every block against canonical prose/reasoning/code and complete Markdown through actual history and keyed disclosures. For the [ordinary transcript](../ui/flower-live-timeline.md), compare each private reasoning item byte-for-byte through authorized history, verify item, turn and run identity and reject any reasoning row or control in the transcript. Reveal parents, never force state. Preserve both drafts, focus and selection through drag. Keep fixture alive through inspection; timings or synthesis alone cannot certify terminal success.

Fast checks use Desktop's browser-conditioned Solid/jsdom and real browser placement. Check 2,400-row subscription bounds, 600 retained rows and 600 groups: classify once; observe only identity/settlement, changed live fields/first-prose boundaries and one token snapshot. Preserve partition keys, restored titles, admission visibility and row ownership during tail growth; reconcile prepend/reorder/settlement and dispose removals. Check bounded queues, sealed/incremental Markdown, plain/reactive caches, local thinking and user-only recall.

Root and child: contract offscreen extent during downward wheel; measure full input travel and each paragraph every frame in both event orders, including momentum beyond two-frame expiry. Require ≤1 CSS px backward travel and correct anchoring after `scrollend`. Cold preview→pending→large Markdown during generation/upward wheel: ≤1 px drift, no blanks, duplicates, malformed cells or lost owner. For 1,200 rows check removed-interior gap height and zero geometry reads on preserved/appended baselines. Protect focus/selection/inspection and restoration provenance. Publish membership once after records, no per-field observers on immutable history. Cover reconnect, pending input, approval and terminal state. [DOM stability](../ui/flower-streaming-stability.md)

## Opening, switching and history

`check_flower_thread_switch.mjs`: 109,600 canonical items, empty short control, product HTTP and production Flower. Measure from trusted click against prior visit's canonical destination. Cold: three stable interactive frames ≤500 ms. At least 20 populated warm switches: **every** cache hit must show correct content and enabled composer within 50 ms, still ready two frames later. Report max and P95. Refresh observer/latest concurrently; show cached reply during delayed read and replacement after release. Concurrent exact edit lookup P95 ≤500 ms. Rapid A/B, final selection, drafts and superseded eligibility must be correct. Missing samples or renderer/HTTP errors fail. Clean commit for navigation/edit/Floret/transport changes.

- Record the first usable selected editor (`firstInteractiveMs`) independently of the first visible text range in the canonical destination (`firstReadableMs`). Either can arrive first. Neither replaces the first jointly ready frame of the uninterrupted three (`firstJointReadyMs`, warm limit), or the third (`ms`, cold limit). Keep both first sightings across transient readiness losses. Report populated cold/warm distributions separately; empty controls still pay the warm maximum but cannot supply reading samples.
- Incident: `scripts/qualify_flower_incident_switch.mjs --fixture=<isolated-fixture.json> --threads=<first>,<second> --output=<report.json>`; consistent copy, fresh deferred Service. Read-only Chromium allows uneditable history; same budgets, cold and twenty alternating clicks with text and enabled composer stable for three frames. Electron covers edits/drafts.
- Scroll: `scripts/qualify_flower_thread_open.mjs --fixture=<isolated-fixture.json> --output=<evidence.json> --history-scroll-steps=80` with `TestServerFlowerHistoryScrollQualification`. Native step 900px (compact folded: `--history-scroll-pixels=180`). Resolve every visible message from the opening and subsequent reading pages by item key and canonical ordinal within the same thread, generation and leaf. Never substitute flat presentation order. Require eight visible identities including short nonleading rows, signed forward/back progress, bounded windows and no new idle reads or settled anchor drift above 1 CSS px. Negative cases reject lost coverage, wrong identity and reversed travel. Reach controls by native scroll.
- Compatibility window: independently decode/repeat the 150-item HTTP selection in order; 512 KiB metadata may reduce count. `TestServerFlowerHistoryAcceptsCompleteReadingSelection` covers all 150 and >8 KiB requests; folded UI need not reach 150. Use authorized history-page for expansion. After reads/motion settle find current process/sequence; filling gaps can split groups. No re-collapse of explicitly open owners.
- Visual: separately inspect `--visual-frames` timestamped compositor JPEGs/geometry for flashes, gaps, clipping, overlap and paintability before observer callbacks. No latency claims from capture. Separate canceled reads/parent events from HTTP/sync errors. `--stability-seconds=1800` (max 3600) checks same paragraph/table/code each frame, no loading/error/owner loss; compare collected heap/DOM/document/listener counts. Retain reports. Settled reading does not replace active generation.

## Responsiveness

Measure idle/early/late/repeat with two production PersistentFloatingWindows, ≥12 monotonic seconds each. Both late samples span a multi-page current process. Each active sample advances viewer acknowledgements for complete presented prose. Check both drafts. Cancel/release/blur/hide invalidates sample. Nonfocusable Electron: primary work-area origin and pointer isolation before show; retain composition, CDP/DOM focus and interruption checks without native keyboard input.

Read counters before press. One CDP session, no backend calls mid-gesture. Independent producer offers moves on absolute 60 Hz slots without awaiting dispatch; skip missed slots. Count actual dispatched moves. Require ≥55 offered/s, ≥45 commits/s, ≥80% idle cadence, ≥30 presented positions/s. Drag P95 ≤75 ms, work−idle ≤25 ms; ≥95% prose markers with P95 ≤250 ms; frame P95 ≤25 ms; reactive P95 ≤12 ms/max 50 ms; no main-thread task ≥100 ms.

Attribute last committed target transform to trusted dispatch within complete MOUSE_DRAGGED span. Match lossless 64-bit main-frame ID commit→draw (possibly later), submitted surface, frame source/sequence, Viz aggregation and complete display report/presentation timestamp on that thread. Forked compositor may present with earlier main frame. Separate inputs lacking presentation; keep nested native spans (synchronous move may end before commit). Use Desktop tile budget. No rAF/DOM substitute, profiling/screencast during timing, or photon/universal claim.

# Boundaries

Desktop supervises fixture, builds, Electron, state, profile, ports and normal cleanup. Dirty evidence certifies no commit. Keep source/lock/host-specific artifacts outside Git. Export private config/canonical evidence via owner-selected directory handle and exclusive create. HTTP counters: known fields, finite nonnegative safe integers only; no response bodies. Seed complete canonical results once. No acceleration, user state/keychain, paid provider, raw DB writes, journal reconstruction, extra lifecycle, virtualization, throttled output, deadline extension or budget waiver.

Preserve Floret's bounded transaction reads, verified ancestry/body batching (v7.106.1), linear active-path/same-read reuse and bounded no-pending-receipt admission with atomic tool settlement (v7.111.3). Show preparing/interaction without deferring execution. Preserve two-stage navigation, single viewport, mounted disclosures and bounded offscreen geometry. Native motion adds no unconditional tail-layout reads. A single Flower observer settles title/disclosure motion and optional tail easing during gestures, including expanded reasoning; keep titles readable, icons static and shimmer identity/phase. Content, terminal and scrolling stay live. Release/cancel/blur restores preferences without replay. Floe owns floating mechanics.

# Evidence

[Runner/regressions](../../scripts/check_flower_long_thread.mjs) and [sustained runner](../../scripts/qualify_flower_long_thread.mjs) define reproducible checks. Detailed run artifacts retain source and cleanup evidence outside Git.
