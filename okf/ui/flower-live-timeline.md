---
type: UI Contract
title: Flower incremental live state
tags: [ui, flower, live, threads]
lifecycle: contract
reviewed_at: "2026-11-28"
---
# Summary

Floret owns canonical history/versions; Redeven authorizes one workspace stream into ThreadCache. UTF-8 growth changes only its item. Merge pages immediately,prune after completion,preserving creation/selection. [Startup](../architecture/flower-startup-presentation.md) accepts first page,confirmed empty or selected detail,never partial Ready.

# Contract

A browser target connection change refreshes pending Computer controls for open root, child and private viewer interests in the authorized namespace. Read the current evidence for the target, check read authority and interest again before queueing, and deliver it to the observer that owns the control.

## Baseline and windows

Send each subscriber the first authorized active child status and lifecycle changes. Readers of the direct parent also receive `child_change` with the changed child ID, its scoped summary (null on removal), and the published direct-child count. Coalesce by parent and child in publication order. The child directory opens in pages of 24 and reconciles concurrent changes with pages already requested. For roots, suppress duplicate progress only with an established reading window carrying text/tokens. Unobserved roots and pending handoffs keep workspace delivery. Publish changed attention, attempts, cancellation and settlement. Reconnect resets baseline and status.

Body-free workspace/account/Computer facts await baseline; accepted reads bypass sidebar prep. One worker coalesces 64 dirty parents; the [adapter](../ai/floret-redeven-adapter-and-projection.md) authorizes. Register before freezing ordered roots. Ready admits transport. Pages carry ≤25 summaries then the shared read status of each authorized thread. `baseline_complete` ends summary membership; `viewer_baseline_complete` marks the final receipt or completing empty Ready/page. Neither delays sidebar paint. Broken observation invalidates, never drops pins. Cancel drains without Next. HTTP keeps partial pages (25 rows). Desktop cancels history/item POSTs. After baseline coalesce shared reads except command confirmation.

[Send](flower-turn-launcher.md#immediate-send-feedback) and Latest install bounded tail interest without reselection. Stale history cannot restore membership or confirm newer commands. Match observer, epoch, root/child slot and reading revision for baseline/delta; other reads/receipts merge authorized metadata only. Keep old interest until correlated HTTP/stream confirmation, then drain only the new revision. Duplicate receipts reuse documents; compare equal-version membership/coverage, not bounds. Same-leaf handoff uses bounded observation, indexed owners and archived body/order/file targets.

Initially ≤80 latest items with 1 KiB previews/Activity summaries under byte cap; anchored default 50. Page ≤150 items/512 KiB; POST ≤64 KiB/150 IDs; locator ≤8 KiB; exact membership ≤448 KiB previews excluding hydrated bodies. Charge max(transmitted, window bytes). Viewer/current events prove no coverage. Refresh intervals without Latest, retain sealed bodies and visible/focused/selected islands, evict inactive documents whole. Prefetch gaps without summary scans.

[Selection](flower-thread-selection.md) keeps reading continuous. A new reading anchor uses the native offset at capture: movement already visible when input is handled is not applied again by a scroll or layout callback. Upward input can page at a stationary edge; preserve visible text/folded header before paint. Resume unused wheel motion only during the same gesture if space returns within 160 ms of last input. Otherwise keep the page, discard motion. Reverse input, disclosure, navigation and Latest cancel motion; reduced motion is immediate. Resume follow only within 1 px of tail.

One observer installs navigation/collapsed rows. Exact same-turn/run proof skips intermediate prose only; active/unknown/trailing/approval/input/unsafe facts stop. Bound repeats by accepted IDs; scroll/expand reaches keyed gaps. [Sequence proofs](flower-tool-sequences.md#membership-and-counts) share HTTP/observer coverage without bodies or new observers. Disclosure retires demand; fresh input restarts it. Foreground pages may publish during baseline. Sealed-prefix reuse requires exact ID/kind/turn/run/both ordinals. Stale windows prove no ends. Receipts align to one preview page/displayed span. Activity/sequence preserve counts, unknowns, mutations, expanded files and authorized frozen fields.

## Bodies and transport

Only active facts for the same run retain progress. Terminal facts release composer before equal-version detail without another read. Keep accepted prose/media/anchors/follow through refresh. Stage sealed chunks behind preview/pending, then commit complete Markdown and restore anchors before paint. Disposed owners cannot correct viewport; horizontal table overflow does not own vertical reading. Defer clipped trailing text/empty margins only.

One observer admits within 160 px. Text/disclosure share two slots, prioritize live/interactive, visible, background, and age every eight admissions. Cancel offscreen/navigation without elapsed timeout. Reads bind item/turn/run/source, use up to 16 KiB at accepted UTF-8 offsets, coalesce/yield without polling/full-prefix reads, and detach parent cancellation on completion. Source/seal changes retire reads but retain content; same-source progress survives. `source_changed` frees slot and awaits authoritative ItemBody; `live:false` alone does not change source. Matching text/pending/locator publish atomically; overlap retains layout and accepted offset. Fail invalid identity/range/prefix/empty nonterminal explicitly. Retry reads, not execution.

Floret validates complete membership. Empty previews require exact source, optional run, matching UTF-8 prefix and safe unread extent; preserve `preview_bytes`, never proof of empty canonical content. Reject missing/duplicate/wrong-kind/execution/order atomically. Diagnostics retain only bounded structural IDs, epoch/scope/revision, versions/counts, mutation/failure references and observed/archive presence, never bodies, args, secrets, error prose or envelope. Repair affected interests only; archives cannot substitute missing observed items. Floret v7.116.0 budgets replacement before assigning membership, references, anchors, locators and deltas; consumption cannot evict members.

Schema 3 uses one decoder. Base64 chunks up to 32 KiB bind ID/index/count/total, scope/revision, contiguous version/offset. Immutable started frames, constant-storage coalescing and byte coverage preserve semantics. Limits: 16 pending batches, 32 MiB per subscriber and 32 MiB global refs. Separate summary/private/child mailboxes. Page pending controls 64 to user boundary, checking leaf/version; oversize individually, no full View/body. Broken sequence/authority invalidates.

## Retention and recovery

Preserve live/visible/focused/selected DOM, height and accessibility. Partition near 24 rows after prose; never split groups. Dispose with owner; replace on thread identity change only. Equal/empty updates retain membership; reproject matching tools. Retain thinking blocks, track empty presence and ignore leaf for empty coverage. [Streaming](flower-streaming-stability.md) owns reuse; [Activity](flower-activity-interaction.md) owns inspection/prepaint placement, not inherited on Fork. Body readiness cannot change restoration provenance. Reveal sealed Markdown at final geometry without animation. Suppress motion until placed. Count once; compact by run/anchors, restore decorations on paging.

Inactive cache: 12 threads/32 MiB estimated; protect selected, retained, in-flight and summary owners. Count bytes only for eviction; baseline replacement/leaving retained documents invalidates estimates. No census for sole live document. Append log: 256 chunks/256 KiB, absolute cursors and exact-source catch-up. Active documents/selection uncapped. Delay catch-up notice 200 ms, not publication. [Composer](flower-turn-launcher.md) owns input.

Reads belong to visible demand, with no speculative intact-session deadline. Actual read failures retry at capped 200/600/1200/2500/5000/10000 ms; release slots during backoff. Auth/incompatible protocol stay explicit. Scoped repair fences revisions, coalesces and retries without lifetime ceiling. Keep content, draft, DOM, disclosure and anchor; healthy siblings continue. Transport loss, 408/429/5xx, unscoped application failure or sync invalidation reconnects through one workspace owner. Navigation/disposal cancels and fences. Never replay unknown commands; canonical admission trumps late errors.

On recoverable disconnect, fresh clients admit authorized HTTP pages and independently read the selected bounded window. Handshakes do not restart demand. Navigation, terminal denial or new Ready fences late reads. Reinstall live interest only on the new connection, never via independent history. Slow intact handshakes retain one read; never replay commands.

For authorized unreadable summaries, `summary_unavailable` distinguishes confirmed `authority_corrupt` from individual `summary_read_failed`. Show read-only settings ID and zero timestamps, not invented runtime state. Keep cached title/time/content. Healthy summaries clear the marker. Cancellation/service closure are not per-thread failures. Show localized “Received, syncing” for accepted sends until observed.

Floating notices preserve layout and minimized center. Keep hidden details inert, Escape/outside dismissal focus-safe, 44 px targets and motion/color preferences. Coalesce busy recovery; no explanation does not mean paused. Restore only on current connection and authoritative selected detail. Dismiss after 2.6 s unless focused/hovered/expanded. Cancellation owns Stopping; restore Resync after timed-out Stop and read settlement. Exit may outlast readiness. See [decisions](flower-approval-surface.md), [read state](flower-read-state.md), [turns](flower-turn-process-disclosure.md).

# Boundaries

Streams/queues/cache are ephemeral, never durable cursors/lifecycle. Preserve database kinds/migrations and complete accessible history; layout grants no authority or data omission.

# Evidence

Env browser suites `plugins/PluginFlowerAdmission`, `FlowerSurface.continuousHistory`, `floatingNotices`, `syncStatus`, `boundedPreview`, `unavailableHistory`: Send release, native reading, recovery/hydration. Earlier prose alone proves no scroll behavior. `internal/ai/flower_preview_contract_test.go`: v7.102.0 membership/locators; mapper tests: atomic publication. Desktop `check-flower-startup.mjs` and `check-flower-navigation.mjs`: one stream, no duplicate scan, cleanup.

[Cache membership](../../internal/flower_ui/src/flowerSyncDiagnostics.client.test.ts), [scoped repair and Goal](../../internal/envapp/ui_src/src/ui/FlowerSurface.historySyncRecovery.browser.test.tsx), [paced cancellation](../../internal/flower_ui/src/readingObservationRecovery.test.ts) and [transport recovery](../../internal/flower_ui/src/liveTransport.test.ts) cover ownership. A 66-member observation plus independent 50-item read accepts the next 66-member delta without repair/extra read.
