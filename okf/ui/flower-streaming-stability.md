---
type: UI Contract
title: Flower streaming stability
tags: [flower, streaming, performance, interaction]
lifecycle: contract
reviewed_at: "2026-11-25"
---
# Summary

Indexed ThreadCache and published incremental Markdown apply actor-native changes only to affected text/DOM. Structural scans use immutable identity without opening retained proxies;rows keep reactive owners,not plain-snapshot getters. Prompt history observes user content/status only;Activity counts follow replaced blocks.

# Contract

Unchanged turn definitions keep their validated item references. Replacing an unrelated live item does not reread historical answers; replacing or removing a referenced item or changing the definitions still validates before publication. A long turn disclosure animates up to 12 process rows at each end, next to the summary and the final answer. All other rows reach the same open or closed state immediately, retaining their DOM and disclosure owners. Tool rows observe visibility only while details are requested or inline fields need it; closing or leaving the document releases the observer.

## Incremental owners

Initialize indexed records from snapshots. Text/extent changes preserve window/turn/decorations; only structure recomputes membership. Argument preview changes one active block. Withdrawn attempts retire; removal restores adjacent action/composer focus unless navigation superseded. Twenty appends over 100 or 10,000 archived items read no historical ordinals.

Retain borrowed DOM, focus/selection and prepend anchors; skip unchanged placements and old-row geometry. Reuse classification with current final/intermediate/live/outcome; Computer subscribes to relevant targets only. Wire windows cannot rebuild retained reading archives. Publish order/coverage/ownership/lifecycle together. Linear check canonical order; stable-sort unusual receipts/decorations without moving uncommitted tail. Compare source ranges before copying; sparse keyed subscribers receive changed facts/removals, not global absence.

Mutation reads no geometry. Nested-tail/disclosure joins existing prepaint pass; explicit reopen may follow, transferred anchors retain offset. Consume native motion once before scroll/event or prepaint advances baseline; range contraction never cancels downward input/momentum before `scrollend`. Anchor movement is not tail admission. Late content keeps correcting that reader. Same-run equal collections retain controllers; new execution needs prefix validation. Measure removed interior heights after membership acceptance while old DOM exists. Running turns don't fold; eligibility preserves checked focus/selection/choices. No unchanged group enumeration.

`createIncrementalMarkdownParser` owns Marked/CJK/GFM: reset baseline, append regions, finish correction. Reuse only exact token/offset identity; matching metadata keeps regions. All authored blocks survive collapse/completion/replacement. [Code](flower-code-highlighting.md), [diagrams](markdown-diagrams.md), [media](flower-inline-media.md) own renderers.

During generation a simple unfinished inline destination shows its inert label; completion restores the authoritative link or literal source. Table tails update changed rows and cells. Stable header-derived column widths, horizontal scroll owners, selected rows and retained media previews survive growth. Neither presentation path owns viewport scrolling or delays transport.

Media resolution, decode and errors preserve frame and neighbor geometry; explicit expansion may resize.

The alternatives address different problems. [Streamdown](https://github.com/vercel/streamdown/tree/main/packages/streamdown) repairs unfinished syntax for presentation and memoizes rendered work. [VS Code Chat](https://github.com/microsoft/vscode/blob/main/src/vs/workbench/contrib/chat/browser/widget/chatContentParts/chatMarkdownContentPart.ts) can morph incremental DOM for active responses while retaining the full source. [Streaming Markdown](https://github.com/thetarnav/streaming-markdown) favors append-only DOM so readers can select already printed text. Flower retains those benefits without adding another parser or delaying visible output: preview only a lexer-confirmed link, reuse sealed DOM and reconcile against the exact source at completion. Escaped punctuation is content, not an instruction to repair the author's Markdown.

## Text/layout

A smaller history preview cannot demote a verified complete body from the same immutable source or trigger an end-of-body read. Final membership owns the answer toolbar and timestamp; pending text disables whole-answer copy and export, not fork. [History scrolling checks](../../internal/envapp/ui_src/src/ui/FlowerSurface.coldHistory.browser.test.tsx) cover focus, spacing, cold reads and readiness.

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
- [Streaming CSS optimizer regression](../../scripts/flower_streaming_css.test.mjs)
- [Native scroll continuity regression](../../internal/envapp/ui_src/src/ui/FlowerSurface.scrollContinuity.browser.test.tsx) and [event-order/momentum checks](../../internal/envapp/ui_src/src/ui/flower/flowerScrollInteraction.test.ts) cover range contraction in both transcript surfaces.
- FlowerSurface.contextErrors shared/browser and i18n tests cover completed-response feedback.
