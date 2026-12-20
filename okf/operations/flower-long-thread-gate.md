---
type: Validation Contract
title: Redi explicit long-thread qualification
tags: [flower, performance, correctness, gates]
lifecycle: contract
reviewed_at: "2026-12-20"
---
# Summary

Qualify complete, responsive Redi conversations and supervised cleanup separately from commit, integration and CI. Record clean source, tools, published dependencies and metrics. Product or dependency changes invalidate timings. Policy-only edits may cite original unchanged-product evidence.

# Contract

## Execution

`node scripts/check_flower_long_thread.mjs --fast` runs regressions. Full runs add switching and sustained work in visible composited Electron with production throttling, frozen Desktop/Env dependencies, temporary profile, mock keychain and basic password store. Fail interruption, missing checks/tools/artifacts, nonzero exit or uncertain cleanup. Keep 110 ms/21 commits/s negative and profile-exclusion tests.

Use published writer. Verify optional seeds privately without workload, deadline or budget changes.

- Switch mounts read-only `REDEVEN_SWITCH_PUBLISHED_FIXTURE` (`writer.json` module/version/Go checksum and `ai/`). Verify sorted digest, profile and counts.
- Sustained loads `REDEVEN_CPU_HISTORY_PREFIX` (`flower-cpu-history-v1`). Verify `seed.json` thread, turns and checkpointed settings/fence/catalog/member DB SHA-256 in empty state. Confirm completed turns via Floret, prepare owned scratch, report reuse and admit remainder.

## Correctness and sustained work

Use real Service, published Floret and fake provider. Verify 500 canonical turns/1,000 messages/1,000 tools. Generate another turn ≥600 s at 80 updates/s, one tool per 60 updates, initial 32 KiB plus prose/reasoning/Markdown. Export canonical terminal result before awaiting UI. Keep fixture live to inspect every block through history and keyed disclosures. Reveal parents normally. Match prose, reasoning, code and complete Markdown. Verify private reasoning bytes and item/turn/run identity via authorized history. Reject private text, standalone reasoning rows and mounted detail content before inspection. Only tool-adjacent [records](../ui/flower-live-timeline.md) with closed, empty, inert panels may offer inspection. Preserve both drafts, focus and selection through drag.

Fast checks use Desktop browser-conditioned Solid/jsdom and browser placement. For 2,400 rows, 600 retained rows and 600 groups classify once. Observe only identity/settlement, changed live fields, first-prose boundaries and one token snapshot. Preserve keys, restored titles, admission visibility and row owners through growth. Reconcile prepend/reorder/settlement, dispose removals. Check bounded queues, sealed/incremental Markdown, plain/reactive caches, private reasoning and user-only recall.

Test [DOM stability](../ui/flower-streaming-stability.md) on root and child. Shrink offscreen extent during downward wheel. Track input travel and every paragraph each frame in both event orders through momentum beyond two-frame expiry. Limit reversal to 1 CSS px and anchor after `scrollend`. During generation/upward wheel require ≤1 px drift from cold preview through pending to large Markdown. Reject blanks, duplicates, malformed cells or lost owner. Check 1,200-row interior removal gap and zero geometry reads on preserved/appended baselines. Preserve focus/selection/inspection and restoration provenance. Publish membership once after records without per-field immutable observers. Cover reconnect, pending input, approval and terminal.

## Opening, switching and history

`check_flower_thread_switch.mjs` uses production Redi/HTTP, 109,600 canonical items and empty short control. Require clean commit for navigation/edit/Floret/transport changes. Fail missing samples or renderer/HTTP errors.

- Time trusted click to prior visit's canonical destination. Require correct content and enabled composer for three consecutive frames. Cold third frame (`ms`) ≤500 ms. Every cache hit including empty control must start that sequence (`firstJointReadyMs`) within 50 ms. Require ≥20 populated warm switches. Keep first usable editor (`firstInteractiveMs`) and first visible destination text (`firstReadableMs`) independently across readiness loss. Report max/P95 and populated cold/warm distributions separately. Empty controls supply no reading samples.
- Refresh observer/latest concurrently. Show cached reply through delayed read, replace on release. Exact concurrent edit lookup P95 ≤500 ms. Verify rapid A/B, final selection, drafts and superseded eligibility.
- `scripts/qualify_flower_incident_switch.mjs --fixture=<isolated-fixture.json> --threads=<first>,<second> --output=<report.json>` uses consistent copy and fresh deferred Service. Apply same budgets and three-frame readiness to cold and twenty alternating Chromium clicks on read-only history. Electron covers edits/drafts.
- `scripts/qualify_flower_thread_open.mjs --fixture=<isolated-fixture.json> --output=<evidence.json> --history-scroll-steps=80` with `TestServerFlowerHistoryScrollQualification` uses native 900 px steps (compact folded `--history-scroll-pixels=180`). Reach controls by scrolling. Match every visible item to opening/reading pages by key and canonical ordinal within thread/generation/leaf. Require eight identities including short nonleading rows, signed progress both ways, bounded windows, zero new idle reads and settled drift ≤1 CSS px. Reject lost coverage, wrong identity and reversed travel.
- Decode/repeat ordered 150-item HTTP selection independently of folded UI. 512 KiB metadata may lower count. `TestServerFlowerHistoryAcceptsCompleteReadingSelection` covers 150 and >8 KiB requests. Expand via authorized history-page. Locate current process/sequence after reads/motion settle and groups split. Preserve explicit expansions.
- Inspect separate `--visual-frames` compositor JPEGs/timestamps/geometry for flashes, gaps, clipping, overlap and pre-observer paintability. Exclude capture from latency. Separate canceled reads/parent events from HTTP/sync errors. `--stability-seconds=1800` (max 3600) tracks same paragraph/table/code every frame without loading, errors or owner loss. Compare collected heap/DOM/document/listener counts. Keep reports and require active generation separately.

## Dense edit and follow

Run [the desktop edit qualification](../../scripts/qualify_redi_dense_edit.mjs) with Node and `REDEVEN_SWITCH_PUBLISHED_FIXTURE` pointing to the verified published writer directory. The script edits turn 900 in a disposable copy, requires automatic compaction and four real read-only tools before prose, and checks at least 1,000 ordered paragraphs. Repeat with `--text-first` to stream prose directly and hold a native selection across final publication before returning by wheel. Both use a local provider that holds completion through reading, selection, ten first-wheel returns and Latest.

Require steady follow frame P95 ≤25 ms, gap <220 px, held anchor drift ≤1 px and the same paragraph through completion. Terminal frames must stay below 100 ms and height range below half a viewport. Retain metrics, RSS, frames, gestures, screenshots and session cleanup evidence. Only a pre-stream history rebuild with explicit recovery is transient.

## Responsiveness

Measure idle/early/late/repeat on two production PersistentFloatingWindows for ≥12 monotonic seconds each. Both late samples span a multi-page current process. Require active viewer acknowledgments advancing through complete presented prose and check both drafts. Reject cancel/release/blur/hide. For nonfocusable Electron isolate pointer at primary work-area origin before show. Retain composition, CDP/DOM focus and interruption checks without native keys.

Read counters before press. Use one CDP session, zero mid-gesture backend calls. Independently offer moves on absolute 60 Hz slots without awaiting dispatch. Skip missed slots and count actual dispatches. Require ≥55 offered/s, ≥45 commits/s, ≥80% idle cadence and ≥30 presented positions/s. Drag P95 ≤75 ms, work−idle ≤25 ms. Require ≥95% prose markers at P95 ≤250 ms, frame P95 ≤25 ms, reactive P95 ≤12 ms/max 50 ms and all main-thread tasks <100 ms.

Trace last committed target transform to trusted dispatch in complete MOUSE_DRAGGED span. Match lossless 64-bit main-frame ID through possibly later draw, submitted surface, source/sequence, Viz aggregation and full display report/presentation timestamp on that thread. Forked compositors may present earlier main frames. Retain nested spans even when synchronous move ends before commit. Separate unpresented inputs. Use Desktop tile budget. Exclude rAF/DOM substitutes, profiling/screencasts during timing and photon/universal claims.

# Boundaries

Desktop supervises fixtures, builds, Electron, state, profile, ports and cleanup. Dirty runs certify no commit. Keep source/lock/host artifacts outside Git. Export private config and canonical evidence by exclusive creation under owner-selected directory handle. HTTP counters allow known nonnegative safe integers only, excluding bodies. Seed complete canonical results once. Forbid acceleration, user state/keychain, paid provider, raw DB writes, journal reconstruction, extra lifecycle, virtualization, output throttling or relaxed budgets/deadlines.

Retain Floret bounded transactions, verified ancestry/body batching (v7.106.1), linear active-path/same-read reuse and bounded no-pending-receipt admission with atomic tool settlement (v7.111.3). Show preparation without delaying execution. Preserve two-stage navigation, single viewport, mounted disclosures and bounded offscreen geometry. Avoid unconditional tail reads on native motion. During gestures one Redi observer settles title/disclosure motion and optional tail easing. Preserve readable titles, static icons, shimmer identity/phase and live content/terminal/scrolling. Restore preferences without replay on release/cancel/blur. Floe owns floating mechanics.

# Evidence

[Runner/regressions](../../scripts/check_flower_long_thread.mjs) and [sustained runner](../../scripts/qualify_flower_long_thread.mjs) retain source and cleanup reports.
