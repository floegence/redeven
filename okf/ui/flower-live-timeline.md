---
type: UI Contract
title: Flower incremental live state
tags: [ui, flower, live, threads]
lifecycle: contract
reviewed_at: "2026-12-10"
---
# Summary

Floret owns canonical history/versions; Redeven authorizes one workspace stream into ThreadCache. UTF-8 growth changes only its item. Merge pages immediately,prune after completion,preserving creation/selection. [Startup](../architecture/flower-startup-presentation.md) accepts first page,confirmed empty or selected detail,never partial Ready.

# Contract

Browser connection changes refresh pending Computer controls for open root, child and private viewer interests. Read current target evidence, recheck namespace, authority and interest, then queue for the owning observer.

## Baseline and windows

Register before freezing ordered roots. Ready admits transport. Stream ≤25 summaries per page and then each authorized thread's shared read status. `baseline_complete` closes summary membership. `viewer_baseline_complete` closes receipts, including empty Ready/page. Paint each page. Body-free workspace/account/Computer updates wait for baseline. Accepted detail reads bypass sidebar preparation. One worker coalesces 64 dirty parents. Broken observation invalidates while retaining pins. Cancellation drains without Next. HTTP retains partial pages of 25, Desktop cancels history/item POSTs. After baseline, coalesce shared reads except command confirmation. [Adapter](../ai/floret-redeven-adapter-and-projection.md)

Send first authorized active child status and changed lifecycle. Direct-parent observers receive `child_change` with ID, scoped summary (null on removal) and published direct-child count. Coalesce by parent/child in publication order and reconcile directory pages of 24 with concurrent changes. Suppress duplicate root progress only after a reading window carries text/tokens. Continue workspace delivery during handoff. Publish attention, attempts, cancellation and settlement. Reconnect resets status and baseline.

Send and Latest install bounded tail interest. Admit baselines/deltas by observer, epoch, root/child slot and reading revision. Other authorized reads merge metadata. Keep old interest until correlated HTTP or stream confirmation, then drain the new revision. Same-leaf handoff uses indexed ownership and archived body/order/file targets. Reuse documents for duplicate receipts. At equal versions compare membership and coverage. Only current observation can confirm a command. [Send feedback](flower-turn-launcher.md#immediate-send-feedback)

Compatibility windows open ≤80 latest items with 1 KiB previews/Activity summaries under the byte cap. Anchored default 50. Limits are 150 items/512 KiB per page, 64 KiB/150 IDs per POST, 8 KiB per locator and 448 KiB of previews for exact membership. Charge the larger of transmitted and window bytes, excluding hydrated bodies from the preview budget. Viewer/current events prove no coverage. Refresh intervals without moving to Latest. Keep sealed bodies and visible/focused/selected islands; evict inactive documents whole. Prefetch gaps without summary scans. Published sibling pages have a separate owner. [Selection](flower-thread-selection.md)

Capture the native offset at anchor creation. Apply each input once. Page even at a stationary upper edge and correct visible text or folded header before paint. Resume clipped wheel motion only within the same gesture and 160 ms of last input. Accumulate at most one viewport or the last single input, whichever is larger. Reverse input, disclosure, navigation and Latest cancel motion. Reduced motion is immediate. Resume follow within 1 px of tail.

One observer installs navigation and collapsed rows. Exact same-turn/run proof may skip intermediate prose up to active, unknown, trailing, approval, input or unsafe facts. Bound repeats by accepted IDs. Scroll/expand reaches keyed gaps. Disclosure retires demand until new input. Foreground pages may publish during baseline. Sealed-prefix reuse requires exact ID, kind, turn, run and both ordinals. Only current windows establish ends. Align receipts to one preview page/displayed span. Retain counts, unknowns, mutations, expanded files and authorized frozen fields. [Sequence proofs](flower-tool-sequences.md#membership-and-counts)

## Bodies and transport

Keep progress only for the active matching run. Terminal facts release the composer before equal-version detail. Retain admitted prose/media, anchors and follow through refresh. Stage sealed chunks until complete Markdown has final geometry, then restore anchors before paint. Dispose corrections with their owner. Tables scroll horizontally. Defer clipped trailing text/empty margins only.

One observer admits within 160 px. Text and disclosures share two slots ordered by live/interactive, visible and background priority, aging every eight admissions. Cancel offscreen/navigation demand. Read ≤16 KiB from accepted UTF-8 offsets under item/turn/run/source identity. Coalesce, yield and detach parent cancellation on completion. Retain content across source/seal changes and progress on the same source. `source_changed` releases the slot pending authoritative ItemBody. `live:false` alone preserves source. Publish text, pending state and locator atomically. Overlap keeps layout and offset. Fail invalid identity, range, prefix or empty nonterminal chunks. Retry the read.

Reasoning remains part of Floret's canonical/provider history but is omitted from Flower's ordinary transcript projection, including embedded and standalone reasoning items. Preserve all assistant prose in source order and keep tool, input, approval, error and turn boundaries; display filtering must not change provider context, reading authority or durable history.

Floret verifies membership atomically, including kind, execution, order and uniqueness. An empty preview requires exact source, optional run, matching prefix and safe unread extent. Preserve `preview_bytes`. v7.116.0 budgets replacement before assigning members, references, anchors, locators and deltas. Record bounded structural IDs, epoch/scope/revision, versions/counts, mutation/failure references and observed/archive presence only. Repair affected interests from observation.

One schema-3 decoder checks Base64 chunks ≤32 KiB by ID/index/count/total, scope/revision and contiguous version/offset. Freeze started frames. Coalesce with constant storage and complete byte coverage. Limit to 16 pending batches, 32 MiB/subscriber and 32 MiB global references. Separate summary, private and child mailboxes. Page controls 64 at a time to the user boundary, rechecking leaf/version. Handle oversize controls individually, never by loading the full view or body. Broken sequence/authority invalidates.

## Retention and recovery

Retain accessible live/visible/focused/selected DOM and heights. Partition near 24 rows after prose, keeping groups together. Replace on thread identity change and dispose with owner. Equal/empty updates retain membership. Reproject matching tools, track empty thinking presence and ignore leaf for empty coverage. Restore decorations when paging. Compact by run/anchor and count once. Retain restoration provenance through hydration. Place sealed Markdown before enabling motion. Activity inspection is local to the original conversation. [Streaming](flower-streaming-stability.md) · [Activity](flower-activity-interaction.md)

Inactive cache holds 12 threads/32 MiB estimated. Protect selected, retained, in-flight and summary owners. Estimate only for eviction, invalidate on baseline replacement or leaving retained documents, and evict whole documents. A sole live document needs no census. Active documents and selection remain uncapped. The append log uses 256 chunks/256 KiB with absolute cursors and exact-source catch-up. Delay only its notice by 200 ms. [Composer](flower-turn-launcher.md)

Read while visible demand persists. On failure release slots and back off 200/600/1200/2500/5000/10000 ms. Keep authorization and incompatibility explicit. Scoped repair fences revisions and coalesces retries for the lifetime of interest; a local read failure cannot cancel or terminate a workspace retry. Preserve content, drafts, DOM, disclosure and anchor while siblings continue. One workspace owner reconnects on transport loss, 408/429/5xx, unscoped failure or sync invalidation. Respect a valid 429 `Retry-After` within a 60-second bound. Desktop SSE uses the 15-second comment heartbeat as byte activity and restarts a visible stream after 60 seconds without bytes; pause the watchdog while hidden and restart its grace period on visibility or focus return. Fresh clients may admit authorized HTTP pages and one independent selected-window read during a slow handshake. Navigation, disposal, terminal denial or new Ready fences old reads. Reinstall live interest on the new connection. Canonical admission settles late errors. Retain unknown commands for explicit recovery.

An authorized history request with a lost observer returns `409 flower_history_observer_unavailable`. Only that conflict on the current reading revision invalidates the workspace observer. One detail loader owns both observed reads and independent snapshots, including cancellation, shared retries and revision ordering. A warm selection reads one bounded snapshot during reconnect or after a stream endpoint rejects the request (400/404/405). Preserve the requested window and retained content on failure. Detail Retry repeats the read; workspace Resync restores observation. Neither replays a command. A validated, converged read clears a detail failure even if the content did not change. Each retained conversation carries its own snapshot-only status until its root observation is admitted. Switching conversations, a Ready handshake or a child observation cannot clear it. A denied, locked or incompatible stream cannot authorize an independent read.

`summary_unavailable` distinguishes `authority_corrupt` from individual `summary_read_failed`. List and stream pages strictly decode each identified summary. A rejected row publishes only an unavailable identity, never its controls or progress; other conversations and the connection stay usable. Ambiguous membership or an invalid envelope fails the page. Show zero unknown timestamps and any cached title/time/content. A valid replacement clears the marker. Cancellation and service closure belong to connection scope. Accepted sends show localized “Received, syncing” until observed.

Floating notices preserve layout, minimized center, inert hidden details, 44 px targets, keyboard focus and motion/color preferences. Coalesce busy recovery. Restore on current connection and authoritative detail. Dismiss after 2.6 s unless focused, hovered or expanded. Cancellation owns Stopping. Restore Resync after timed-out Stop and read settlement. Exit can outlast readiness. [Decisions](flower-approval-surface.md) · [Read state](flower-read-state.md) · [Turns](flower-turn-process-disclosure.md)

# Boundaries

Streams/queues/cache are ephemeral, never durable cursors/lifecycle. Preserve database kinds/migrations and complete accessible history; layout grants no authority or data omission.

# Evidence

`server_flower_history_test.go` verifies typed observer loss and independent canonical selection over HTTP. `FlowerSurface.liveRecovery.browser.test.tsx` covers snapshot-first and Ready-first handoff, retained content and explicit retry, terminal access/version gates and no turn replay.

Env browser suites `apps/AppFlowerAdmission`, `FlowerSurface.continuousHistory`, `floatingNotices`, `syncStatus`, `boundedPreview`, `unavailableHistory`: Send release, native reading, recovery/hydration. Earlier prose alone proves no scroll behavior. `internal/ai/flower_preview_contract_test.go`: v7.102.0 membership/locators; mapper tests: atomic publication. Desktop `localEnvironmentFlowerSurfaceAdapter.client.test.tsx`: stalled stream detection, SSE heartbeat activity and hidden-window watchdog pause. Desktop `check-flower-startup.mjs` and `check-flower-navigation.mjs`: one stream, no duplicate scan, cleanup. `check-flower-summary-isolation.mjs`: a terminal peer with stale progress, selection, one explicit send, and an editable draft after observer replacement with no replay.

[Cache membership](../../internal/flower_ui/src/flowerSyncDiagnostics.client.test.ts), [scoped repair and Goal](../../internal/envapp/ui_src/src/ui/FlowerSurface.historySyncRecovery.browser.test.tsx), [paced cancellation](../../internal/flower_ui/src/readingObservationRecovery.test.ts) and [transport recovery](../../internal/flower_ui/src/liveTransport.test.ts) cover ownership. A 66-member observation plus independent 50-item read accepts the next 66-member delta without repair/extra read.

[Timeline projection](../../internal/flower_ui/src/flowerTimelineProjection.test.ts), [historical reading](../../internal/flower_ui/src/flowerReadingMessage.test.ts) and [runtime projection](../../internal/flower_ui/src/runtimeCurrentView.test.ts) verify hidden reasoning, retained public prose/activity and unchanged canonical runtime records.
