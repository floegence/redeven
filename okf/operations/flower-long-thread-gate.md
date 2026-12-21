---
type: Validation Contract
title: Redi explicit long-thread qualification
tags: [flower, performance, correctness, gates]
lifecycle: contract
reviewed_at: "2026-12-20"
---
# Summary

Qualify Redi correctness, responsiveness and cleanup outside commit, integration and CI. Record clean source, tools, published dependencies and metrics. Reuse timings only for policy edits that leave product and dependencies unchanged. Dirty runs certify no commit.

# Contract

## Execution

`node scripts/check_flower_long_thread.mjs --fast` includes profile exclusion and negative 110 ms/21 commits/s cases. Full runs add switching and sustained work in visible composited Electron with production throttling, frozen Desktop/Env dependencies, temporary profile, mock keychain and basic password store. Fail interruption, omissions, missing tools/artifacts, nonzero exit or uncertain cleanup.

Verify optional published seeds privately with unchanged workload and budgets.

- Read-only `REDEVEN_SWITCH_PUBLISHED_FIXTURE` requires `writer.json` module/version/Go checksum, `ai/`, sorted digest, profile and counts.
- Load `REDEVEN_CPU_HISTORY_PREFIX` (`flower-cpu-history-v1`) into empty state. Verify `seed.json` thread, turns and checkpointed settings/fence/catalog/member DB SHA-256. Confirm completion via Floret, prepare scratch, report reuse and admit remainder.

## Correctness and sustained work

Use real Service, published Floret and fake provider for 500 canonical turns/1,000 messages/1,000 tools. Add ≥600 s at 80 updates/s, one tool/60 updates, initial 32 KiB plus prose, reasoning and Markdown. Export canonical terminal result before awaiting UI.

On live fixture reveal parents normally. Match every block (including code and complete Markdown) through history and keyed disclosures. Verify private reasoning bytes and item/turn/run identity via authorized history only. Before inspection reject private text, standalone reasoning rows or mounted details. Require closed, empty, inert panels on tool-adjacent [records](../ui/flower-live-timeline.md). Drag preserves drafts, focus and selection.

Fast Desktop Solid/jsdom and browser checks classify 2,400 rows, 600 retained rows and 600 groups once. Observe identity/settlement, changed live fields, first prose and one token snapshot only. Preserve keys/titles/visibility/owners, reconcile prepend/reorder/settlement and dispose removals. Test queue bounds, Markdown streaming/sealing, caches, privacy and user-only recall.

For root/child [DOM stability](../ui/flower-streaming-stability.md) track travel and paragraphs per frame in both event orders through momentum beyond two-frame expiry. Shrink offscreen extent on downward wheel. Limit reversal to 1 CSS px, anchor after `scrollend`. During generation/upward wheel limit preview→pending→Markdown drift to 1 px. Reject gaps, duplicates, malformed cells and lost owners. Check interior removal at 1,200 rows, zero preserved/appended geometry reads and stable focus, selection, inspection and restoration. Publish membership once after records. Cover reconnect, pending input, approval and terminal.

## Opening, switching and history

`check_flower_thread_switch.mjs` runs production Redi/HTTP on 109,600 canonical items plus empty control. Navigation/edit/Floret/transport changes require clean commit. Fail missing samples and renderer/HTTP errors.

- From trusted click require prior canonical destination and enabled composer for three frames. Cold third frame (`ms`) ≤500 ms. Warm first (`firstJointReadyMs`) ≤50 ms on every hit including empty control. Require ≥20 populated warm switches. Retain first editor/text times (`firstInteractiveMs`/`firstReadableMs`) independently across readiness loss. Report max/P95 and populated cold/warm distributions separately. Exclude empty reading samples.
- Refresh observer/latest concurrently. Keep cached reply until delayed result. Exact concurrent edit P95 ≤500 ms. Check rapid A/B, final selection, drafts and superseded eligibility.
- `scripts/qualify_flower_incident_switch.mjs --fixture=<isolated-fixture.json> --threads=<first>,<second> --output=<report.json>` uses consistent copy and fresh deferred Service. Apply same budgets and three-frame test to cold and twenty alternating Chromium clicks on read-only history. Electron covers edits/drafts.
- `scripts/qualify_flower_thread_open.mjs --fixture=<isolated-fixture.json> --output=<evidence.json> --history-scroll-steps=80` with `TestServerFlowerHistoryScrollQualification` scrolls natively to controls in 900 px steps (compact folded `--history-scroll-pixels=180`). Match every visible key and canonical ordinal to opening/reading pages within thread/generation/leaf. Require eight identities including short nonleading rows, both directions without reversal, bounded windows, zero new idle reads and settled drift ≤1 CSS px.
- Repeat ordered 150-item HTTP selections independent of folding (512 KiB metadata cap). `TestServerFlowerHistoryAcceptsCompleteReadingSelection` covers 150 and >8 KiB requests. Expand via authorized history-page. Locate process/sequence after reads, motion and splits settle. Keep explicit expansions.
- Inspect `--visual-frames` JPEGs/timestamps/geometry outside timing for flashes, gaps, clipping, overlap and pre-observer paintability. Separate cancellation/parent events from HTTP/sync errors. `--stability-seconds=1800` (max 3600) tracks paragraph/table/code every frame without loading, errors or owner loss. Compare collected heap/DOM/document/listener counts. Retain reports. Test active generation separately.

## Dense edit and follow

Run [desktop edit](../../scripts/qualify_redi_dense_edit.mjs) with Node and verified `REDEVEN_SWITCH_PUBLISHED_FIXTURE`. Edit turn 900 in disposable copy. Require automatic compaction, four read-only tools before prose and ≥1,000 ordered paragraphs. Repeat `--text-first` for direct prose and native selection through completion before wheel return. Hold local completion through reading, selection, ten first-wheel returns and Latest.

Follow frame P95 ≤25 ms, gap <220 px, anchor drift ≤1 px. Keep paragraph through completion. Terminal frames <100 ms, height range <half viewport. Retain metrics/RSS, frames, gestures, screenshots and cleanup proof. Only explicitly recovering pre-stream rebuilds are transient.

On macOS and Linux the isolated HTTP service must stay below 1 GiB peak RSS. Its kernel high-water mark includes preparation, compression and stream publication. Keep periodic process samples for attribution. For local adoption only, `REDEVEN_DENSE_EDIT_CANDIDATE_MODFILE` can name a temporary Go manifest with only the Floret requirement changed to the verified candidate. The fixture writer must still match the published module. Record both identities and repeat with the published engine before release.

## Responsiveness

Use two production PersistentFloatingWindows. Measure idle/early/late/repeat ≥12 monotonic seconds each, both late samples spanning a multi-page process. Check both drafts and advancing acknowledgments through all presented prose. Reject cancel/release/blur/hide. For nonfocusable Electron position pointer at primary work-area origin before show. Check composition, CDP/DOM focus and interruption without native keys.

Read counters before press. One CDP session, no mid-gesture backend calls. Offer moves independently at absolute 60 Hz, skip missed slots and count dispatches.

- Require ≥55 offers/s, ≥45 commits/s, ≥80% idle cadence and ≥30 presented positions/s. Drag P95 ≤75 ms, work−idle ≤25 ms.
- Require ≥95% prose markers at P95 ≤250 ms, frame P95 ≤25 ms, reactive P95 ≤12 ms/max 50 ms, main-thread tasks <100 ms.

Trace committed transform to trusted dispatch in complete MOUSE_DRAGGED span. Match lossless 64-bit main-frame ID through draw, submitted surface, source/sequence, Viz and full display report/presentation timestamp on that thread. Account for delayed draw, forked compositors and nested spans ending before commit. Separate unpresented inputs. Apply Desktop tile budget. Exclude rAF/DOM proxies, timed profiling/screencasts and photon claims.

# Boundaries

Desktop supervises builds, fixtures, Electron, profiles, ports and cleanup. Keep reports outside Git. Create private config/evidence exclusively under owner-selected directory handle. HTTP counters accept known nonnegative safe integers only, no bodies. Seed canonical results once. Forbid acceleration, user state/keychain, paid providers, raw DB writes, journal reconstruction, extra lifecycle, virtualization, throttling or relaxed budgets/deadlines.

Preserve bounded Floret transactions, verified ancestry/body batching (v7.106.1), linear active-path reuse and bounded admission without pending receipts plus atomic tool settlement (v7.111.3). Keep preparation nonblocking, two-stage navigation, one viewport, mounted disclosures and bounded offscreen geometry. Avoid unconditional tail reads. One Redi gesture observer settles title/disclosure motion and optional easing. Preserve titles, icons, shimmer phase, live content and scrolling. Restore preferences without replay on release/cancel/blur. Floe owns floating mechanics.

# Evidence

[Regressions](../../scripts/check_flower_long_thread.mjs) and [sustained runner](../../scripts/qualify_flower_long_thread.mjs) retain source and cleanup reports.
