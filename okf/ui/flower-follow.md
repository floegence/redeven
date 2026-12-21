---
type: UI Contract
title: Redi automatic follow and reading
tags: [flower, scrolling, streaming, selection]
lifecycle: contract
reviewed_at: "2026-12-20"
---
# Summary

One [viewport controller](../../internal/flower_ui/src/flowerScrollTail.ts) owns the choice between following new content and holding a reading position. Editing a message, observing the first tool and publishing an answer all use the same rules. [Streaming stability](flower-streaming-stability.md) owns data and rendering order.

# Contract

When a disclosure press pauses live follow, transfer any short contraction allowance to its reading anchor without changing the scroll extent. Keep the button under the pointer through click dispatch. Newly revealed content consumes that space.

A clipped upward gesture at the very top preserves live follow through first overflow unless earlier history is available. Resolve wheel travel before advancing animations or an [edited reply](flower-message-editing.md#interaction-and-reading-position). Actual upward scrolling immediately hands control to the reader. Show Latest while paused more than 1 CSS px short of the end, past it in retained reading space, or missing a later page. At the physical end including retained space, downward input or End can restore follow without a native scroll event. Ease away remaining space. Respect selections, disclosure inspection and preparation. Layout changes alone keep reading intent.

Downward input advances live animation. Opening a tool group holds its title. Closing restores prior live follow across blur and plain clicks. The disclosure owns this decision independently of its layout anchor. After partial downward scroll require [real closing range](flower-turn-process-disclosure.md#placement-and-motion) to reach live edge. Scrolling up or selecting cancels. Contraction alone cannot resume. Accept real downward travel to a shrinking tail before anchor correction. Set `data-redi-scroll-debug` on a viewport in DevTools for local input, geometry and follow logs without message data. [Browser coverage](../../internal/envapp/ui_src/src/ui/FlowerSurface.readingSequence.browser.test.tsx)

[FlowerConversationTimeline](../../internal/flower_ui/src/FlowerConversationTimeline.tsx) joins published pages and live tail across main, private, SubAgent, Automation design/execution, Tessiven, Apps Build Studio, Projects and terminal. Share viewport Latest even read-only, controller, gutter, tail compensation, interruption and reduced motion. Measure reading anchors within their own scrollport so moving a panel preserves selection and adds no reading space. Apply clipped upward wheel once on arrival.

During a live append the browser may clip a wheel at the last painted bottom. For one frame only, accept actual forward travel to that edge if the wheel overshoots that edge by more than 1 CSS px, viewport dimensions match and there is no selection, inspection, preparation or retained space. A nearby position, resize or expired edge cannot establish intent.

[AnswerMarkdown](../../internal/flower_ui/src/AnswerMarkdown.tsx) transfers an assistant block between live, process and final rows within the same publication. Match reader, generation, thread, turn, run, item and block. Retain the parser and mounted prose. Restore both native selection endpoints and direction only when the moved nodes survive and focus and selection still permit it. Release unclaimed blocks at the microtask checkpoint. Navigation and revocation end ownership.

A paused [reading document](../../internal/flower_ui/src/flowerReadingDocument.ts) refreshes forward from its first mounted row. When its former tail process ends at the root page boundary, sample one continuation on the same journal leaf before publication. This keeps the moving answer mounted even at row 41. Preserve ordinary paging in earlier history.

Keep the 160-row sibling window bounded when inline tools load member pages automatically. Release their readers with the evicted edge and restore them on reverse paging. Preserve visible, focused, selected and explicitly expanded rows. A staged refresh cannot evict readers from the published document.

Absorb small transient contractions during live follow. On completion ease a remaining streaming spacer to zero without waiting for another resize. When a short reply only needs position compensation, keep the preceding question stationary until subsequent growth absorbs that space. Keep spacer changes local to the viewport and its end pseudo-element. Respect reduced motion.

# Boundaries

The runtime assigns an attempt when it records a physical send. Discarding a preview for compaction cannot advance that attempt. The reader consumes the current draft through window promotion and canonical settlement.

# Evidence

[Controller tests](../../internal/flower_ui/src/flowerScrollTail.test.ts) exercise edge timing and terminal space. [Publication tests](../../internal/envapp/ui_src/src/ui/FlowerSurface.assistantPublication.browser.test.tsx) cover ordering, geometry and backward selections. [Dense edit qualification](../operations/flower-long-thread-gate.md#dense-edit-and-follow) checks the real desktop renderer.
