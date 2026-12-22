---
type: UI Contract
title: Redi streaming stability
tags: [flower, streaming, performance, interaction]
lifecycle: contract
reviewed_at: "2026-12-22"
---
# Summary

Indexed ThreadCache and incremental Markdown update only affected text and DOM. Structural scans use immutable identity without opening retained proxies. Rows keep reactive owners. Prompt history observes user content and status. Activity counts follow block replacement.

# Contract

Revalidate references on definition change/removal. Keep all disclosure owners, animating ≤12 process rows per end. Observe only requested tool detail/inline fields until close or unmount.

## Shared conversation presentation

First Send keeps the same editor and one visible user message through the [outbox handoff](../../internal/flower_ui/src/FlowerSurface.tsx). [Terminal bindings](flower-terminal-activity.md#shared-shell-controls) can precede admission. Let the matching receipt or confirmed current transfer selection, including later edits. Keep the accepted composer visible while the first detail loads. Retain the destination guard for navigation and pending decisions.

[ThreadCache](../../internal/flower_ui/src/threadCache.ts) schedules admitted openings/updates including buffered successors. One [session](../../internal/flower_ui/src/flowerReadingSession.ts) per authorized reader coalesces leaves. Reopening cancels stale work. Keep backoff across deltas. Retry transient history reads under existing signal, never commands. Resample all open pages together with fresh cursors after failure. Surface denial/invalid data immediately.

Missing nodes/invalid cursors fail their leaf until new demand. For [quiet/overtaken failures](../../internal/envapp/ui_src/src/ui/FlowerSurface.readingSequence.browser.test.tsx), require pre-navigation tool identity, terminal duration and answer to match reopening in main, private and SubAgent views. [Commit tests](../../internal/flower_ui/src/flowerReadingSession.client.test.ts) check child failure, replacement, cancellation and denial.

[Follow and reading](flower-follow.md) covers timeline, bottom-edge races, final Markdown transfer, selection and motion across hosts.

Drain authorized [stream queue](../../internal/flower_ui/src/flowerPresentationQueue.ts) before private revision change. Reconnect retains authorized content/draft but pauses receipts and execution controls. Drop reader on terminal failure/owner change. After authorization restore bounded private position/folds by adapter/parent/child/generation. Separate text/tool IDs under one concurrency cap. [Read state](flower-read-state.md)

## Incremental owners

Index canonical IDs. Only structure changes membership. Text/extent updates retain windows, turns and decorations. Preview one argument block. Restore nearby focus on withdrawal unless navigating. Twenty appends over 100 or 10,000 archived rows read zero historical ordinals.

Keep DOM, selection, focus, prepend anchors and reading archives. Reuse classification with current outcome. Scope Computer observers to targets. Publish order, coverage, owner and lifecycle together. Check order linearly. Stable-sort unusual receipts around fixed uncommitted tail. Copy changed ranges and notify changed/removed keys.

Mutations read zero geometry. Share one prepaint tail/disclosure correction after native motion. Only live follow buffers brief contraction via bounded space consumed by growth. Clear on reading, navigation, preparation, viewport change or reduced motion. Anchor motion cannot admit tail. Reuse equal same-run controllers. Verify execution prefixes. Measure retiring interiors before removal. Keep running turns open. Protect focus, selection and choices without rescans. Scale bounded close time to visible contraction.

Published `createIncrementalMarkdownParser` owns Marked/CJK/GFM reset/append/finish. Preserve tokens, offsets and authored blocks through fold, completion and replacement. Disable lexer-confirmed unfinished links. Reconcile final escapes. Update changed table cells/rows at stable widths, scroll and selection. Deliver independently of viewport. Preserve media geometry through resolution, decode and error until expanded. [Code](flower-code-highlighting.md) · [Diagrams](markdown-diagrams.md) · [Media](flower-inline-media.md)

Floret marks tail removals `published` or `withdrawn`. Reading changes describe controls only. All readers keep published prose visible through late leaf and pending page/body reads. One complete row takes over by document/generation/turn/run/item even if page arrives first. Retire drafts on withdrawal, failure, cancellation, attempt replacement or owner change. Unmarked removal without pending read cannot prove publication.

A final marker may promote committed prose to root. On typed stale read confirm newer authorized root final revision matching generation/turn/item/source/extent. Return byte-free `source_changed` and `reading_leaf`. Refresh via session without advancing observation. Keep same-execution/ordinal prose until fresh bytes complete. Never transfer offsets or poll retired pins. [Recovery](flower-failure-recovery.md#live-reading-recovery)

Read contiguous UTF-8 in ≤16 KiB chunks. Yield per chunk and retry from accepted offset. Keep one loading boundary until complete. Publish Markdown at any size including cold/private history. Preserve literal selection. Check last segment on ordered append and retain mounted blocks. Activate media on viewport demand.

Streamed table, list and blockquote links share [icon geometry](flower-citations.md#website-icons). On root promotion anchor header height in one layout when paused, animating entry during live follow. If auto-fold removes a preview above paused answer, anchor answer at viewport center through contraction. Preserve follow, manual disclosure, selection and gestures.

[Streamdown](https://github.com/vercel/streamdown/tree/main/packages/streamdown) repairs syntax, [VS Code Chat](https://github.com/microsoft/vscode/blob/main/src/vs/workbench/contrib/chat/browser/widget/chatContentParts/chatMarkdownContentPart.ts) morphs DOM and [Streaming Markdown](https://github.com/thetarnav/streaming-markdown) favors append-only selection. Seal DOM with one published parser.

## Text/layout

Keep complete verified bytes over shorter same-source previews without reread. Last final owns toolbar, timestamp and Fork anchor. [Actions](flower-message-appearance.md#completed-assistant-answers) require all finals in order. [Cold history](../../internal/envapp/ui_src/src/ui/FlowerSurface.coldHistory.browser.test.tsx)

Clipped dialogue marks either boundary even on open. Retain admitted rows. Queue nearest missing body within lookahead. Admit at final geometry and correct anchors prepaint. Closed processes request no bodies. Keep live/disclosure/latest owners. Check prose and gaps across native scroll frames.

Fade new prose over 320ms with 20 fixed CSS highlights and originating foreground token (`currentColor` uses highlight tree). Avoid DOM splits, style reads and per-frame writes. Preserve history/corrections/link/code/media ink. Limit 32 groups/owner and 8,192 chars/128 nodes per region. Paint oversized/unsupported immediately. Clear on hide/reset/disposal/reduced motion/forced colors. Preserve selection through completion and drag/resize.

Both hosts pin Lightning CSS 1.33.0 for `::highlight()` with optimization, minification and warnings. Reconnect stages cold sealed bodies at final geometry. Dispose font listeners. Bound Unicode companion tail. Retain measured offscreen DOM/height via `content-visibility:auto`. Keep near/live/focused/selected sections visible. Gate measurement alone by intersection. Correct once prepaint.

## Queue/verification

Yield between ordered envelopes after 4ms including reactions. Publish recovery before batch throws. Ready waits for drain. Pause reads at 16 frames/1 MiB. Fence and release on epoch/failure/disposal.

Coalesce contiguous single-item appends by thread/item/turn/run/revision/attempt except timing or monotonic progress. Preserve clears, UTF-8, semantics and versions. Reject gaps once/batch. Limit 64 frames, 4 MiB and 250ms (75ms during input). An ordered timer may replace stalled rAF. Admit one 32 MiB envelope plus reserve with backpressure. Diagnose timing/structure only. Confirm successful copy for 1.6s.

[Long-thread qualification](../operations/flower-long-thread-gate.md) owns real-Service metrics and canonical/DOM checks outside integration. Verify provider, crypto and peak memory separately. On `response_validation` after `response.completed` keep prose, localized failure and safe copyable details. Render peer text literally. Accept source-only search variation without error or retry. Require complete catalogs across hosts.

# Boundaries

Floret owns runtime/storage, Floe parsing, Redeven projection/DOM. Preserve drafts, visible content, retry and navigation on failure.

# Evidence

Chromium [acceptance](../../scripts/check_flower_ui.sh) covers wheel, contraction, private reconnect/revocation, SubAgent folds, both Automation readers, Tessiven overflow and Studio switching.

Ease live lines toward measured bottom, retaining velocity on retarget. Track growth once/frame from the last two measured advances. [Follow](flower-follow.md) separates progress lane exit from automatic folding and protects surviving text across both. [Enter](../../internal/envapp/ui_src/src/ui/FlowerSurface.pagedSend.browser.test.tsx) checks reversal and paused drift (≤1 CSS px) through long completed folds.

- [Indexed records](../../internal/flower_ui/src/runtimeThreadRecord.test.ts)
- [Publication](../../internal/envapp/ui_src/src/ui/FlowerSurface.assistantPublication.browser.test.tsx) checks one answer per frame across delayed page/body reads.
- [Reply qualification](../../scripts/check_flower_reply_publication.mjs) edits live Chromium chat over HTTP/SSE across UTF-8 preview boundary. Test transient history failure with delayed reads and intermediate [direct reply](flower-turn-process-disclosure.md#placement-and-motion) painted inside process before finalization. Require one visible reply, no header and ≤1 CSS px question/reply edge drift.
- [Link completion, scroll extent, offset and paragraph position](../../internal/envapp/ui_src/src/ui/FlowerSurface.streamingLinkScroll.browser.test.tsx)
- [Table link wrapping](../../internal/envapp/ui_src/src/ui/FlowerMarkdown.liveGeometry.browser.test.tsx) and [paused drift on auto-fold](../../internal/envapp/ui_src/src/ui/FlowerSurface.readingSequence.browser.test.tsx) (≤1 CSS px across main, private and SubAgent).
- [Streaming CSS optimizer regression](../../scripts/flower_streaming_css.test.mjs)
- [First overflow, manual reading and contraction](../../internal/envapp/ui_src/src/ui/FlowerSurface.scrollContinuity.browser.test.tsx) · [Order/momentum](../../internal/envapp/ui_src/src/ui/flower/flowerScrollInteraction.test.ts)
- FlowerSurface.contextErrors shared/browser and i18n tests cover completed-response feedback.
