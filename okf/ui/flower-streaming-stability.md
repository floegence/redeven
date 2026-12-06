---
type: UI Contract
title: Flower streaming stability
tags: [flower, streaming, performance, interaction]
lifecycle: contract
reviewed_at: "2026-12-06"
---
# Summary

Indexed ThreadCache and published incremental Markdown apply actor-native changes only to affected text/DOM. Structural scans use immutable identity without opening retained proxies;rows keep reactive owners,not plain-snapshot getters. Prompt history observes user content/status only;Activity counts follow replaced blocks.

# Contract

Validate referenced items on definition change, replacement or removal, not on unrelated live updates. Long turn disclosure animates at most 12 process rows per end; others settle immediately, retaining DOM/owners. Observe tool visibility only for requested details/inline fields; release on close or unmount.

## Incremental owners

Index by canonical identity. Text/extent changes keep window, turn and decorations. Recompute membership only for structural change; argument preview touches one block. Retire withdrawn attempts and restore nearby focus unless navigation supersedes. Twenty appends with 100 or 10,000 archived rows must read zero historical ordinals.

Preserve DOM/selection/focus/prepend anchors. Reuse classification with current outcome. Computer subscribes only to relevant targets. Wire windows never rebuild reading archives. Publish order, coverage, ownership and lifecycle together. Check order linearly, stable-sort unusual receipts without moving uncommitted tail. Compare ranges before copying, notify changed/removed keys only.

Mutations read no geometry. Join nested tail/disclosure in one prepaint correction. Consume native motion once before advancing baseline; contraction preserves downward momentum through `scrollend`. Anchor motion does not admit a tail. Reuse equal same-run controllers, verify prefix on new execution. Measure removed interiors after accepting membership while DOM exists. Never fold running turns or enumerate unchanged groups to protect focus/selection/choices.

Published `createIncrementalMarkdownParser` owns Marked/CJK/GFM reset/append/finish. Preserve exact token/offset identity and authored blocks through collapse, completion and replacement. Unfinished links are inert only when lexer-confirmed; reconcile final source including escapes. Update changed table cells/rows, keeping widths, horizontal scroll, selection and media. Neither parser nor renderer delays delivery or owns viewport. [Code](flower-code-highlighting.md) · [Diagrams](markdown-diagrams.md) · [Media](flower-inline-media.md). Resolution/decode/error preserve neighbors; explicit expansion may resize.

Keep displayed assistant rows across settlement and a newer leaf until the matching document, generation, turn and run publish their replacement. Retire same-leaf withdrawals and replaced attempts promptly. Transfer prose to a body reference when bounded canonical chunks supply the text. Reuse a full draft only after verifying its bytes.

Streamed link labels in lists and blockquotes keep their layout through destination completion. Preserve tail follow and manual reading position.

Design comparisons: [Streamdown](https://github.com/vercel/streamdown/tree/main/packages/streamdown) repairs syntax, [VS Code Chat](https://github.com/microsoft/vscode/blob/main/src/vs/workbench/contrib/chat/browser/widget/chatContentParts/chatMarkdownContentPart.ts) morphs DOM, [Streaming Markdown](https://github.com/thetarnav/streaming-markdown) favors append-only selection. Use one published parser and sealed DOM.

## Text/layout

A shorter preview cannot demote complete verified bytes from the same immutable source or trigger an end read. Final membership owns toolbar/timestamp. Pending text disables whole-answer copy/export, not fork. [Cold history](../../internal/envapp/ui_src/src/ui/FlowerSurface.coldHistory.browser.test.tsx)

At either edge, even in the opening, clipped canonical dialogue is a boundary, not prose. Keep admitted interval mounted. Within page lookahead the shared body queue reads nearest missing document; admit at final geometry, correct anchor before paint. Closed processes demand no bodies. Keep live/disclosure/latest owners. Compare simultaneously visible prose and spacing on consecutive native scroll frames, not just settled anchor.

Fade new prose over 320ms with 20 fixed CSS highlights using originating foreground token (`currentColor` resolves against highlight tree). No DOM splits, style reads or per-frame writes. History/corrections/links/code/media keep ink. Bound 32 groups/owner and diff to 8,192 chars/128 nodes/region; oversize/unsupported are immediate. Clear on hide/reset/dispose/reduced motion/forced colors. Completion and hot drag/resize settle without losing selection.

Pin Lightning CSS 1.33.0 for both hosts (1.32.0 warns on valid `::highlight()`). Preserve all optimized/minified phases without suppressing warnings. Stage cold sealed bodies over reconnect, reveal at final geometry. Dispose font listeners; bound Unicode companion tail. Measured offscreen sections keep DOM/intrinsic height via `content-visibility:auto`. Keep near/live/focused/selected visible. Intersection gates measurement, never paint on a native jump. One prepaint correction owner.

## Queue/verification

One ordered reactive queue yields between envelopes after 4ms including reactions. Publish recovery within batch before throw. Ready waits for drain; other reads pause at 16 frames/1 MiB. Fence/release on epoch/failure/dispose.

Coalesce contiguous single-item appends for same thread/item/turn/run/revision/attempt, except time/monotonic progress. Preserve clears, UTF-8, semantics and versions; reject gaps once per batch. Bound 64 frames, 4 MiB, 250ms (75ms hot input). Timer may replace stalled rAF without overtaking growth. Admit one 32 MiB envelope plus reserve with backpressure. Diagnose timing/structure only. Copy success lasts 1.6s, not denial.

[Long-thread qualification](../operations/flower-long-thread-gate.md) owns real-Service metrics and canonical/DOM disclosure outside integration gates. Synthetic results cannot certify provider, crypto or peak memory. `response_validation` after `response.completed` retains prose, localized verification failure and safe copyable details. Peer text literal; no automatic retry or error for accepted source-only search variation. Complete catalogs on both hosts.

# Boundaries

Floret owns runtime/persistence, Floe generic parsing, Redeven product projection/DOM. Keep drafts and visible content usable after failure; explicit retry and navigation.

# Evidence

- [Indexed records](../../internal/flower_ui/src/runtimeThreadRecord.test.ts)
- [Assistant publication](../../internal/envapp/ui_src/src/ui/FlowerSurface.assistantPublication.browser.test.tsx) samples visible prose across delayed pages and body reads.
- [Streaming link geometry](../../internal/envapp/ui_src/src/ui/FlowerSurface.streamingLinkScroll.browser.test.tsx) measures scroll extent, offset and a visible paragraph across destination chunks and closure.
- [Streaming CSS optimizer regression](../../scripts/flower_streaming_css.test.mjs)
- [Native scroll continuity regression](../../internal/envapp/ui_src/src/ui/FlowerSurface.scrollContinuity.browser.test.tsx) and [event-order/momentum checks](../../internal/envapp/ui_src/src/ui/flower/flowerScrollInteraction.test.ts) cover range contraction in both transcript surfaces.
- FlowerSurface.contextErrors shared/browser and i18n tests cover completed-response feedback.
