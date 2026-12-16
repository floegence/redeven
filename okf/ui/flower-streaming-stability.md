---
type: UI Contract
title: Flower streaming stability
tags: [flower, streaming, performance, interaction]
lifecycle: contract
reviewed_at: "2026-12-15"
---
# Summary

Indexed ThreadCache and incremental Markdown update only affected text and DOM. Structural scans use immutable identity without opening retained proxies. Rows keep reactive owners. Prompt history observes user content and status. Activity counts follow block replacement.

# Contract

Validate references on definition change, replacement or removal. Long disclosures animate ≤12 process rows at each end and retain all owners. Observe tool visibility only for requested details or inline fields. Release on close or unmount.

## Shared conversation presentation

[ThreadCache](../../internal/flower_ui/src/threadCache.ts) emits reading work only for admitted openings and updates, including buffered successors. One [session](../../internal/flower_ui/src/flowerReadingSession.ts) per authorized reader coalesces newer leaves. A replacement opening cancels obsolete refresh work; ordinary deltas do not restart the backoff. Retry transient reads under the existing cancellation signal. Resample all open pages together after failure, never publish partial groups or reuse a failed sample's cursors. Keep denial and invalid data actionable without automatic retry. Recovery reads history only, never commands.

An unavailable node or invalid cursor fails its own leaf. Only a new demand can replace that boundary. Verify [quiet and overtaken failures](../../internal/envapp/ui_src/src/ui/FlowerSurface.readingSequence.browser.test.tsx) in the main, private and SubAgent readers. Before navigation, the tool identity, terminal duration and answer must already match reopening. [Commit checks](../../internal/flower_ui/src/flowerReadingSession.client.test.ts) cover failed child pages, obsolete boundaries, cancellation and denied reads.

While following live output, downward input can advance the animation. Opening a tool group holds its title for inspection. Closing the same group restores uninterrupted following. After a partial downward scroll, resume only if the [real closing range](flower-turn-process-disclosure.md#placement-and-motion) reaches the live edge. Scrolling up or selecting text cancels resumption. Range contraction alone never opts a paused reader into following. [Browser coverage](../../internal/envapp/ui_src/src/ui/FlowerSurface.readingSequence.browser.test.tsx)

[FlowerConversationTimeline](../../internal/flower_ui/src/FlowerConversationTimeline.tsx) joins the published reading document to the live tail for the parent, private side reader and SubAgent detail. Automation design and execution, Tessiven and Build Studio embed the same Flower surface. Keep Latest with the viewport, including read-only execution. Every reader uses the same scroll controller, stable gutter, tail compensation, interruption checks and reduced-motion behavior. A fully clipped upward wheel moves the history anchor once when the page arrives.

Use the [presentation queue](../../internal/flower_ui/src/flowerPresentationQueue.ts) for each authorized stream. Drain before changing the private reading revision. On reconnect retain the same authorized content and draft while pausing receipts and execution controls. Discard the reader on a terminal failure or owner change. Store only bounded position and disclosure choices for private returns, scoped to adapter, parent, child and generation. Restore after an authorized opening. Text and tool detail reads share the physical concurrency limit with isolated request identities. [Read state](flower-read-state.md)

## Incremental owners

Index canonical IDs. Preserve windows, turns and decorations on text/extent updates. Only structure changes membership. Preview one argument block. Withdrawal restores nearby focus unless navigation supersedes. Twenty appends over 100 or 10,000 archived rows read zero historical ordinals.

Preserve DOM, selection, focus and prepend anchors. Reuse classification with current outcome. Scope Computer observers to relevant targets. Keep reading archives. Publish order, coverage, owner and lifecycle together. Check order linearly. Stable-sort unusual receipts around the fixed uncommitted tail. Copy changed ranges. Notify changed/removed keys.

Mutations read zero geometry. Tail and disclosure share one prepaint correction. Consume native motion before advancing baseline. During live following, a short natural contraction may reserve bounded streaming tail space; later natural growth consumes that space, while user reading, navigation, preparation, viewport changes and reduced motion clear it immediately. Anchor motion cannot admit a tail. Reuse equal same-run controllers and verify new execution prefixes. Measure retired interiors before DOM removal. Keep running turns open. Protect focus, selection and choices without scanning unchanged groups. Disclosure close duration follows the visible contraction height within a bounded range so large process folds do not release their final pixels in one frame.

Published `createIncrementalMarkdownParser` owns Marked/CJK/GFM reset/append/finish. Preserve tokens, offsets and authored blocks across fold, completion and replacement. Disable lexer-confirmed unfinished links. Reconcile final escapes. Update changed table cells/rows at stable widths, scroll and selection. Delivery and viewport remain independent. Media resolution, decode and error preserve geometry until expansion. [Code](flower-code-highlighting.md) · [Diagrams](markdown-diagrams.md) · [Media](flower-inline-media.md)

The shared reading session owns pending publication. An invalidation can precede a new leaf; an older page can finish before the requested page. Keep visible Markdown through both, then let the matching canonical row take over exactly once when complete. Scope it to document, generation, turn, run and item. An authorized withdrawal, ordinary removal without a pending read or replaced attempt retires the draft.

Read visible replies in contiguous UTF-8 chunks up to 16 KiB. Yield the shared queue slot after each chunk and resume from the accepted offset on retry. Stage partial assistant ranges behind one loading boundary. Once coverage is complete, publish Markdown automatically at any size, including cold history and private conversations. Preserve the user's literal selection across input chunks. Ordered Markdown appends check the last segment and keep existing blocks mounted. Media activation follows viewport demand.

Streamed link labels in lists and blockquotes retain layout through destination completion. Preserve tail follow and manual reading position.

[Streamdown](https://github.com/vercel/streamdown/tree/main/packages/streamdown) repairs syntax, [VS Code Chat](https://github.com/microsoft/vscode/blob/main/src/vs/workbench/contrib/chat/browser/widget/chatContentParts/chatMarkdownContentPart.ts) morphs DOM, [Streaming Markdown](https://github.com/thetarnav/streaming-markdown) favors append-only selection. Seal DOM with one published parser.

## Text/layout

Keep complete verified bytes over shorter same-source previews without an end read. Only the last ordered final item owns one turn toolbar and timestamp. [Answer actions](flower-message-appearance.md#completed-assistant-answers) include every final item in order and stay disabled when the complete answer is unavailable; Fork anchors the last final item. [Cold history](../../internal/envapp/ui_src/src/ui/FlowerSurface.coldHistory.browser.test.tsx)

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

[Flower UI acceptance](../../scripts/check_flower_ui.sh) exercises the shared native wheel and streaming contraction cases, private reconnect and access loss, SubAgent disclosure, both automation readers, Tessiven overflow and Studio preview switching in Chromium.

While following live text, ease each new line toward the measured bottom even when viewport height changes with it. Retarget bursts without resetting velocity. Preserve the last position across the small loss of progress chrome; growth consumes that space. Manual scroll, automatic folds, width changes and navigation supersede the handoff. [Publication](../../internal/envapp/ui_src/src/ui/FlowerSurface.assistantPublication.browser.test.tsx) checks a single visible answer per frame. [Ordinary Enter](../../internal/envapp/ui_src/src/ui/FlowerSurface.pagedSend.browser.test.tsx) checks reversal and paused-reading drift (≤1 CSS px); completed processes also cover long folds.

- [Indexed records](../../internal/flower_ui/src/runtimeThreadRecord.test.ts)
- [Visible prose across delayed page/body reads](../../internal/envapp/ui_src/src/ui/FlowerSurface.assistantPublication.browser.test.tsx)
- [Link completion, scroll extent, offset and paragraph position](../../internal/envapp/ui_src/src/ui/FlowerSurface.streamingLinkScroll.browser.test.tsx)
- [Streaming CSS optimizer regression](../../scripts/flower_streaming_css.test.mjs)
- [Range contraction on both surfaces](../../internal/envapp/ui_src/src/ui/FlowerSurface.scrollContinuity.browser.test.tsx) · [Event order/momentum](../../internal/envapp/ui_src/src/ui/flower/flowerScrollInteraction.test.ts)
- FlowerSurface.contextErrors shared/browser and i18n tests cover completed-response feedback.
