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

Unchanged turn definitions keep their validated item references. Replacing an unrelated live item does not reread historical answers; replacing or removing a referenced item or changing the definitions still validates before publication. A long turn disclosure animates up to 12 process rows at each end, next to the summary and the final answer. All other rows reach the same open or closed state immediately, retaining their DOM and disclosure owners. Tool rows observe visibility only while details are requested or inline fields need it; closing or leaving the document releases the observer.

## Incremental owners

Index snapshots by canonical identity. Text/extent updates retain window, turn and decorations; recompute membership only on structure change. Argument preview touches one block. Withdrawn attempts retire; restore nearby focus unless navigation supersedes. Twenty appends over 100 or 10,000 archived items must read no historical ordinals.

Retain DOM, selection/focus and prepend anchors. Reuse classification with current outcome; subscribe Computer only to relevant targets. Wire windows never rebuild reading archives. Publish order, coverage, ownership and lifecycle together. Check order linearly; stable-sort unusual receipts without moving uncommitted tail. Compare ranges before copying and notify only changed/removed keys.

Mutations read no geometry. Join nested-tail/disclosure into prepaint correction. Consume native motion once before advancing baseline; range contraction cannot cancel downward momentum before `scrollend`. Anchor movement is not tail admission. Reuse controllers for equal same-run collections; verify prefix for new execution. Measure removed interiors after membership acceptance while DOM exists. Running turns never fold; check focus, selection and choices without enumerating unchanged groups.

Published `createIncrementalMarkdownParser` owns Marked/CJK/GFM reset/append/finish. Reuse exact token/offset identity and preserve every authored block on collapse, completion and replacement. [Code](flower-code-highlighting.md), [diagrams](markdown-diagrams.md) and [media](flower-inline-media.md) own rendering. Show inert labels only for lexer-confirmed unfinished links; finish with exact source, respecting escapes. Update changed table cells/rows without losing header widths, horizontal scroll, selected rows or media. Neither path delays delivery or owns viewport scroll.

Media resolution, decode and errors preserve frame and neighbor geometry; explicit expansion may resize.

When a live batch retires assistant output and announces a newer reading leaf, keep the displayed rows until the reading document publishes the replacement page. Settlement can precede that page. Match the document, generation, turn and run. Same-leaf withdrawal and replaced attempts retire promptly. A published body reference can take over the displayed prose once the bounded canonical reads supply its text. Reuse a complete long draft only after matching its content against the canonical chunks.

Inside streamed lists and blockquotes, the link label keeps its line layout while the destination arrives. Following the tail and manually reading earlier paragraphs both preserve position as the link becomes clickable.

Design references: [Streamdown](https://github.com/vercel/streamdown/tree/main/packages/streamdown) repairs incomplete syntax, [VS Code Chat](https://github.com/microsoft/vscode/blob/main/src/vs/workbench/contrib/chat/browser/widget/chatContentParts/chatMarkdownContentPart.ts) morphs active DOM, [Streaming Markdown](https://github.com/thetarnav/streaming-markdown) favors append-only selection. Flower uses one published parser, sealed DOM and final source reconciliation.

## Text/layout

A smaller history preview cannot demote a verified complete body from the same immutable source or trigger an end-of-body read. Final membership owns the answer toolbar and timestamp; pending text disables whole-answer copy and export, not fork. [History scrolling checks](../../internal/envapp/ui_src/src/ui/FlowerSurface.coldHistory.browser.test.tsx) cover focus, spacing, cold reads and readiness.

At either reading edge, including older rows in the opening window, a clipped canonical dialogue item is a read boundary, not visible prose. Keep the admitted interval mounted. Read the nearest missing document within the page lookahead using the shared body queue; admit it at final geometry and correct the current reading anchor before paint. Closed process rows do not demand their bodies. Live output, manual disclosures and the latest destination keep their existing owners. Native traversal qualification compares simultaneously visible prose and relative spacing on consecutive frames, not just a single anchor after the wheel settles.

Fade new prose with its theme foreground over 320 ms with 20 fixed CSS highlights, not DOM splits/style reads/per-frame writes. Use the originating element's foreground token: highlight `currentColor` resolves against the highlight tree. History/corrections/links/code/media retain ink. Bound 32 groups per owner and diff 8,192 chars/128 nodes per region; larger or unsupported immediate. Clear on hidden/reset/dispose/reduced-motion/forced-colors, settle on completion or hot drag/resize without losing selection.

Both hosts pin Lightning CSS 1.33.0 (1.32.0 warns on valid `::highlight()`); preserve all phases after optimization/minification, no warning suppression. `scripts/flower_streaming_css.test.mjs` checks both modes with installed plugins. Stage cold sealed bodies across reconnect then reveal final geometry. Dispose font listeners; bounded Unicode companion tail. Offscreen measured sections retain DOM/intrinsic height with `content-visibility:auto`; near/live/focused/selected explicitly visible. Intersection gates measurement, not paint: native jumps paint before callback. One prepaint correction owner.

## Queue/verification

One ordered reactive queue yields between envelopes after cooperative 4 ms including reactions. Recovery publishes within batch before throw. Ready waits drain, other reads pause at 16 frames/1 MiB; epoch/failure/dispose fences/releases.

Coalesce contiguous single-item appends for exact thread/item/turn/run/revision/attempt except time/monotonic progress. Preserve semantics/clears/UTF-8/versions; gap rejects batch once. Bounds 64 frames, 4 MiB, 250 ms or 75 ms hot input. Timer may replace stalled rAF without overtaking growth. Admit one 32 MiB envelope plus reserve with backpressure. Diagnostics timings/structure only; copy success 1.6 s, not denial.

[Long-thread](../operations/flower-long-thread-gate.md) owns explicit real-Service CPU/allocation/wire/frame/input/output and canonical disclosure measurement, outside integrated gates. Synthetic samples do not certify provider, crypto or peak memory. `response_validation` after `response.completed` retains prose with localized verification failure and safe copyable details. Peer text literal, no automatic retry, no error for accepted source-only search variation. Both locales catalogs complete on both hosts.

# Boundaries

Floret remains the runtime/persistence owner; Floe owns generic parsing; Redeven owns product projection and DOM adapters. Failures keep drafts and visible content usable, with explicit retry and navigation.

# Evidence

- [Indexed records](../../internal/flower_ui/src/runtimeThreadRecord.test.ts)
- [Assistant publication](../../internal/envapp/ui_src/src/ui/FlowerSurface.assistantPublication.browser.test.tsx) samples visible prose across delayed pages and body reads.
- [Streaming link geometry](../../internal/envapp/ui_src/src/ui/FlowerSurface.streamingLinkScroll.browser.test.tsx) measures scroll extent, offset and a visible paragraph across destination chunks and closure.
- [Streaming CSS optimizer regression](../../scripts/flower_streaming_css.test.mjs)
- [Native scroll continuity regression](../../internal/envapp/ui_src/src/ui/FlowerSurface.scrollContinuity.browser.test.tsx) and [event-order/momentum checks](../../internal/envapp/ui_src/src/ui/flower/flowerScrollInteraction.test.ts) cover range contraction in both transcript surfaces.
- FlowerSurface.contextErrors shared/browser and i18n tests cover completed-response feedback.
