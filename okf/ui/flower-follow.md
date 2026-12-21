---
type: UI Contract
title: Redi automatic follow and reading
tags: [flower, scrolling, streaming, selection]
lifecycle: contract
reviewed_at: "2026-12-20"
---
# Summary

One [viewport controller](../../internal/flower_ui/src/flowerScrollTail.ts) manages live follow and reading position across edits, first tools and answer publication. [Streaming stability](flower-streaming-stability.md) owns data and rendering order throughout these transitions.

# Contract

A disclosure press pauses follow. Transfer contraction space to the anchor without resizing. Hold the button under the pointer through click. Revealed content consumes the space.

Clipped upward input at the top preserves follow through first overflow unless earlier history exists. Resolve wheel travel before animation or an [edited reply](flower-message-editing.md#interaction-and-reading-position). Actual upward travel pauses immediately. Show Latest when paused >1 CSS px short, past the end in retained space or missing later pages. At physical end including retained space, End or downward input can resume without a scroll event. Ease away slack. Respect selection, inspection and preparation. Layout cannot change intent.

Downward input advances live animation. Opening tools anchors the title. Closing restores prior follow across blur/plain clicks independently of layout anchors. After partial downward travel require [real closing range](flower-turn-process-disclosure.md#placement-and-motion) to reach live edge. Upward scroll or selection cancels. Contraction alone cannot resume. Accept downward travel to shrinking tail before correction. DevTools `data-redi-scroll-debug` logs input, geometry and follow locally without messages. [Browser coverage](../../internal/envapp/ui_src/src/ui/FlowerSurface.readingSequence.browser.test.tsx)

[FlowerConversationTimeline](../../internal/flower_ui/src/FlowerConversationTimeline.tsx) joins pages and live tail in main, private, SubAgent, Automation design/execution, Tessiven, Apps Build Studio, Projects and terminal. Share Latest even read-only, controller, gutter, tail compensation, interruption and reduced motion. Anchor within each scrollport so panel movement preserves selection without adding space. Apply clipped upward wheel once on arrival.

For one frame after live append, accept real forward travel clipped at the last painted bottom only for wheel overshoot >1 CSS px, unchanged dimensions and no selection, inspection, preparation or retained space. Proximity alone proves nothing.

[Markdown](../../internal/flower_ui/src/AnswerMarkdown.tsx) transfers the parser and DOM across live, process and final rows within a publication. Match reader, generation, thread, turn, run, item and block. Bound deferred offscreen layout by measured paragraph heights and frames. Finish without further input. Anchor paragraph gaps to their message before the enclosing process. Restore surviving selection endpoints and direction if focus and selection permit. Release unclaimed blocks at the microtask checkpoint. Navigation and revocation end ownership.

Refresh paused [reading document](../../internal/flower_ui/src/flowerReadingDocument.ts) from first mounted row. If its former tail ends at root page boundary, sample one same-leaf continuation before publishing to keep row 41 mounted. Earlier history pages normally.

Bound siblings to 160 rows during automatic tool paging. Release evicted readers, restoring on reverse. Protect visible, focused, selected and explicitly expanded rows. Staging cannot evict published readers.

Absorb small live contractions. Ease residual streaming spacer to zero on completion without waiting for resize. For short replies hold the preceding question until growth absorbs position compensation. Scope changes to viewport and end pseudo-element. Respect reduced motion.

# Boundaries

Only a physical send advances the runtime attempt. Discarded compaction previews cannot. Read current draft through promotion and settlement.

# Evidence

[Controller tests](../../internal/flower_ui/src/flowerScrollTail.test.ts) cover edge timing and space. [Publication tests](../../internal/envapp/ui_src/src/ui/FlowerSurface.assistantPublication.browser.test.tsx) cover order, geometry and backward selection. [Dense edit qualification](../operations/flower-long-thread-gate.md#dense-edit-and-follow) exercises desktop rendering.
