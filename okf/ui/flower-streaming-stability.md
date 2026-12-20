---
type: UI Contract
title: Redi streaming stability
tags: [flower, streaming, performance, interaction]
lifecycle: contract
reviewed_at: "2026-12-19"
---
# Summary

Indexed ThreadCache and incremental Markdown update only affected text and DOM. Structural scans use immutable identity without opening retained proxies. Rows keep reactive owners. Prompt history observes user content and status. Activity counts follow block replacement.

# Contract

Validate references on definition change, replacement or removal. Long disclosures animate ≤12 process rows at each end and retain all owners. Observe tool visibility only for requested details or inline fields. Release on close or unmount.

## Shared conversation presentation

[ThreadCache](../../internal/flower_ui/src/threadCache.ts) schedules only admitted openings/updates including buffered successors. One [session](../../internal/flower_ui/src/flowerReadingSession.ts) per authorized reader coalesces newer leaves. Replacement openings cancel obsolete work. Keep backoff through deltas. Retry transient history reads under existing signal, never commands. After failure resample all open pages together with fresh cursors. Surface denial or invalid data without retry.

Unavailable nodes/invalid cursors fail their leaf until new demand. [quiet and overtaken failures](../../internal/envapp/ui_src/src/ui/FlowerSurface.readingSequence.browser.test.tsx) require tool identity, terminal duration and answer to match reopening before navigation across main, private and SubAgent views. [Commit checks](../../internal/flower_ui/src/flowerReadingSession.client.test.ts) cover child failure, replacement, cancellation and denial.

A clipped upward gesture at the very top preserves live follow through first overflow unless earlier history is available. Resolve wheel travel before advancing animations or an [edited reply](flower-message-editing.md#interaction-and-reading-position). Actual upward scrolling immediately hands control to the reader. Show Latest while paused more than 1 CSS px short of the end, past it in retained reading space, or missing a later page. At the physical end including retained space, downward input or End can restore follow without a native scroll event. Ease away remaining space. Respect selections, disclosure inspection and preparation. Layout changes alone keep reading intent.

Downward input advances live animation. Opening a tool group holds its title. Closing restores prior live follow across blur and plain clicks. The disclosure owns this decision independently of its layout anchor. After partial downward scroll require [real closing range](flower-turn-process-disclosure.md#placement-and-motion) to reach live edge. Scrolling up or selecting cancels. Contraction alone cannot resume. Accept real downward travel to a shrinking tail before anchor correction. Set `data-redi-scroll-debug` on a viewport in DevTools for local input, geometry and follow logs without message data. [Browser coverage](../../internal/envapp/ui_src/src/ui/FlowerSurface.readingSequence.browser.test.tsx)

[FlowerConversationTimeline](../../internal/flower_ui/src/FlowerConversationTimeline.tsx) joins published pages and live tail across main, private, SubAgent, Automation design/execution, Tessiven, Apps Build Studio, Projects and terminal. Share viewport Latest even read-only, controller, gutter, tail compensation, interruption and reduced motion. Measure reading anchors within their own scrollport so moving a panel preserves selection and adds no reading space. Apply clipped upward wheel once on arrival.

Drain each authorized stream’s [presentation queue](../../internal/flower_ui/src/flowerPresentationQueue.ts) before private revision change. Reconnect retains authorized content/draft but pauses receipts and execution controls. Drop reader on terminal failure or owner change. Restore bounded private position and folds by adapter/parent/child/generation after authorization. Isolate text/tool request IDs under one concurrency cap. [Read state](flower-read-state.md)

## Incremental owners

Index canonical IDs. Preserve windows, turns and decorations on text/extent updates. Only structure changes membership. Preview one argument block. Withdrawal restores nearby focus unless navigation supersedes. Twenty appends over 100 or 10,000 archived rows read zero historical ordinals.

Preserve DOM, selection, focus and prepend anchors. Reuse classification with current outcome. Scope Computer observers to relevant targets. Keep reading archives. Publish order, coverage, owner and lifecycle together. Check order linearly. Stable-sort unusual receipts around the fixed uncommitted tail. Copy changed ranges. Notify changed/removed keys.

Mutations read zero geometry. Tail and disclosure share one prepaint correction after native motion. Only live follow may buffer brief contraction with bounded tail space consumed by growth. Clear on reading, navigation, preparation, viewport change or reduced motion. Anchor motion cannot admit tail. Reuse equal same-run controllers and verify execution prefixes. Measure retiring interiors before removal. Keep running turns open and protect focus, selection and choices without rescanning groups. Scale bounded close duration with visible contraction.

Published `createIncrementalMarkdownParser` owns Marked/CJK/GFM reset/append/finish. Preserve tokens, offsets and authored blocks across fold, completion and replacement. Disable lexer-confirmed unfinished links. Reconcile final escapes. Update changed table cells/rows at stable widths, scroll and selection. Delivery and viewport remain independent. Media resolution, decode and error preserve geometry until expansion. [Code](flower-code-highlighting.md) · [Diagrams](markdown-diagrams.md) · [Media](flower-inline-media.md)

Floret marks reading-tail removals as `published` or `withdrawn`. Reading changes describe controls, not why a draft left. Main, private and SubAgent views keep the visible published prose across a late leaf notification, pending reads and body loading. One complete row takes over by document/generation/turn/run/item, even if the page arrives first. Withdrawals, failed or canceled runs, attempt replacement and owner changes retire the draft. An unmarked removal without a pending read does not establish publication.

A final marker can move a committed assistant item from its process to the root. On a typed stale read, confirm a newer final revision in the authorized root page with matching generation, turn, item, source and extent. Return byte-free `source_changed` and `reading_leaf`. Refresh through the reading session without advancing observation. Preserve visible prose for the same execution and ordinal until fresh bytes are complete. Never transfer an offset or poll a retired pin. [Failure recovery](flower-failure-recovery.md#live-reading-recovery)

Read ≤16 KiB contiguous UTF-8 chunks, yielding per chunk and retrying from accepted offset. Use one assistant loading boundary until complete. Publish Markdown at any size including cold/private history. Preserve literal selection. Ordered appends check last segment and retain mounted blocks. Activate media on viewport demand.

Streamed links in tables, lists and blockquotes share [icon geometry](flower-citations.md#website-icons). When an answer moves from its process to the root, apply header height in one anchored layout for paused readers. Animate header entrance during live follow. When an automatic turn fold removes a preview above a paused answer, the transcript anchors the answer at the viewport center through the contraction. Preserve live follow, manual disclosure, selection and active gestures.

[Streamdown](https://github.com/vercel/streamdown/tree/main/packages/streamdown) repairs syntax, [VS Code Chat](https://github.com/microsoft/vscode/blob/main/src/vs/workbench/contrib/chat/browser/widget/chatContentParts/chatMarkdownContentPart.ts) morphs DOM, [Streaming Markdown](https://github.com/thetarnav/streaming-markdown) favors append-only selection. Seal DOM with one published parser.

## Text/layout

Keep verified complete bytes over shorter same-source previews without reread. Last ordered final owns toolbar, timestamp and Fork anchor. [Answer actions](flower-message-appearance.md#completed-assistant-answers) require all final items in order. [Cold history](../../internal/envapp/ui_src/src/ui/FlowerSurface.coldHistory.browser.test.tsx)

Clipped dialogue at either edge marks a boundary, including on open. Keep admitted rows mounted. Within lookahead, queue the nearest missing body. Admit at final geometry and correct anchors before paint. Closed processes request zero bodies. Keep live/disclosure/latest owners. Check prose and gaps on consecutive native scroll frames.

Fade new prose over 320ms with 20 fixed CSS highlights and the originating foreground token (`currentColor` uses the highlight tree). Avoid DOM splits, style reads and per-frame writes. History/corrections/links/code/media keep ink. Bound 32 groups/owner and 8,192 chars/128 nodes per region. Oversize/unsupported paints immediately. Clear on hide/reset/disposal/reduced motion/forced colors. Completion and hot drag/resize preserve selection.

Both hosts pin Lightning CSS 1.33.0 for `::highlight()` with optimization, minification and warnings enabled. Reconnect stages cold sealed bodies at final geometry. Dispose font listeners. Bound the Unicode companion tail. Measured offscreen sections retain DOM/height via `content-visibility:auto`. Keep near/live/focused/selected sections visible. Intersection gates measurement only. Correct once before paint.

## Queue/verification

Yield between ordered envelopes after 4ms including reactions. Publish recovery before batch throws. Ready waits for drain. Pause reads at 16 frames/1 MiB. Fence and release on epoch/failure/disposal.

Coalesce contiguous single-item appends by thread/item/turn/run/revision/attempt except timing or monotonic progress. Preserve clears, UTF-8, semantics and versions. Reject gaps once per batch. Limit to 64 frames, 4 MiB and 250ms (75ms during hot input). A timer may replace stalled rAF in order. Admit one 32 MiB envelope plus reserve with backpressure. Diagnose timing and structure only. Confirm successful copies for 1.6s.

[Long-thread qualification](../operations/flower-long-thread-gate.md) owns real-Service metrics and canonical/DOM checks outside integration gates. Provider, crypto and peak memory require separate evidence. On `response_validation` after `response.completed`, retain prose, localized failure and safe copyable details. Render peer text literally. Accept source-only search variation without error or automatic retry. Both hosts require complete catalogs.

# Boundaries

Floret owns runtime/storage, Floe parsing, Redeven projection/DOM. Preserve drafts, visible content, retry and navigation on failure.

# Evidence

Chromium [Redi UI acceptance](../../scripts/check_flower_ui.sh) covers wheel, contraction, private reconnect/revocation, SubAgent folds, both Automation readers, Tessiven overflow and Studio switching.

Ease live lines toward measured bottom through height changes and retarget bursts without losing velocity. Track sustained growth using the last two measured advances, once per animation frame. Hold position on progress chrome loss until growth, manual scroll, automatic fold, width change or navigation. [Ordinary Enter](../../internal/envapp/ui_src/src/ui/FlowerSurface.pagedSend.browser.test.tsx) checks reversal and paused drift (≤1 CSS px), including long completed folds. [Publication](../../internal/envapp/ui_src/src/ui/FlowerSurface.assistantPublication.browser.test.tsx) checks answer continuity.

- [Indexed records](../../internal/flower_ui/src/runtimeThreadRecord.test.ts)
- [Visible prose across delayed page/body reads](../../internal/envapp/ui_src/src/ui/FlowerSurface.assistantPublication.browser.test.tsx) checks one answer per frame during publication.
- [Reply publication qualification](../../scripts/check_flower_reply_publication.mjs) edits a live conversation in Chromium over HTTP and SSE across the UTF-8 preview boundary. Run both a transient history failure with delayed reads and an intermediate [direct reply](flower-turn-process-disclosure.md#placement-and-motion) before finalization. Require the latter to paint inside the process. In both, verify one visible reply, no header and ≤1 CSS px drift of question and reply edges.
- [Link completion, scroll extent, offset and paragraph position](../../internal/envapp/ui_src/src/ui/FlowerSurface.streamingLinkScroll.browser.test.tsx)
- [Table link wrapping](../../internal/envapp/ui_src/src/ui/FlowerMarkdown.liveGeometry.browser.test.tsx) and [paused table drift during automatic folds](../../internal/envapp/ui_src/src/ui/FlowerSurface.readingSequence.browser.test.tsx) (≤1 CSS px in main, private and SubAgent readers).
- [Streaming CSS optimizer regression](../../scripts/flower_streaming_css.test.mjs)
- [First overflow, manual reading and range contraction across transcripts](../../internal/envapp/ui_src/src/ui/FlowerSurface.scrollContinuity.browser.test.tsx) · [Event order/momentum](../../internal/envapp/ui_src/src/ui/flower/flowerScrollInteraction.test.ts)
- FlowerSurface.contextErrors shared/browser and i18n tests cover completed-response feedback.
