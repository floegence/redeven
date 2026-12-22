---
type: UI Contract
title: Redi automatic follow and reading
tags: [flower, scrolling, streaming, selection]
lifecycle: contract
reviewed_at: "2026-12-22"
---
# Summary

One [intent](../../internal/flower_ui/src/flowerReadingIntent.ts) per reader drives the [viewport](../../internal/flower_ui/src/flowerScrollTail.ts). Switching threads preserves deliberate reading. Inspecting tools changes layout without cancelling live follow. See [publication order](flower-streaming-stability.md).

# Contract

[Sessions](../../internal/flower_ui/src/flowerReadingSession.ts) bookmark latest or a row and offset separately from disclosure state. Reauthorize private data first. Send and Latest choose latest before loading. Old-page prefetch and disclosures cannot cancel this destination. Discard a bookmarked history window with later pages when returning to latest. Send clears an earlier transcript selection. A new selection still pauses. [Edits](flower-message-editing.md#interaction-and-reading-position) await replacement. Reader input supersedes pending returns. Late results never navigate another reader.

Resolve wheel travel before moving. Upward travel, earlier page requests and selections pause follow. Ignore clipped input without history. Apply pending upward distance once. Show Latest when paused over 1 CSS px behind, in retained space or missing later pages. Downward input or End at the physical bottom restores follow even without a scroll event. Ease away retained space. Layout alone never resumes.

Keep the previous content height as a temporary minimum while replacing rows. A deferred pass preserves it across subsequent publications. Credit travel already visible before sampling the reading anchor. Apply subsequent travel once to that anchor, then release the minimum and compensate the completed layout. A clamp on release never counts as travel. Restore the original inline minimum on release, rebind or disposal. A retry can inherit the protected range without shortening it.

Classify offsets consistently before wheel dispatch and through the next layout. During replacement or range contraction, credit upward travel from the reachable edge within the wheel distance plus 1 CSS px for rounding. A downward gesture agrees with following even after settlement. In the fractional rounding band probe the reachable offset and restore actual travel synchronously. Hold the composer dock while measuring its release at the current zoom. A stationary press in the gutter, a lost mouse release or a key or touch with no travel must not leave follow suspended. Preserve native momentum on stable content. [Native input coverage](../../internal/envapp/ui_src/src/ui/FlowerSurface.scrollContinuity.browser.test.tsx) complements the [compaction and switching cases](../../internal/envapp/ui_src/src/ui/FlowerSurface.sendLatest.browser.test.tsx).

Nested controls hold geometry through click. Transfer contraction space unchanged until expansion absorbs it. Release on close, removal or one motion interval after new output. Further receipts never restart it. Local hydration is independent. Reveal a short expansion near the live edge when its heading stays on screen. Partial downward travel can resume on the same [control closing](flower-turn-process-disclosure.md#placement-and-motion) at the real edge. Upward reading and selection win. Enable `data-redi-scroll-debug` for local geometry logs without content.

[Timeline](../../internal/flower_ui/src/FlowerConversationTimeline.tsx) shares pages, live tail, Latest, gutter, compensation and reduced motion across main, private, SubAgent, Automation design/run, Tessiven, Apps Build Studio, Projects, terminal and read-only views. Scrollport-relative anchors prevent panel movement adding space or losing selection.

[Inspected details](flower-activity-interaction.md) retain their expanded content and selection across refreshes. Nested native disclosures use the open state of the enclosing details element. A press holds position through the click. Only deliberate reading outlasts the inspection.

For one frame during live growth, accept actual downward travel clipped at the last painted edge only for wheel overshoot >1 CSS px, unchanged viewport and no selection, inspection, preparation or spacer. Mere proximity never qualifies.

[Markdown](../../internal/flower_ui/src/AnswerMarkdown.tsx) transfers the parser and DOM across live, process and final rows within a publication. Match reader, generation, thread, turn, run, item and block. Bound deferred offscreen layout by measured paragraph heights and frames. Finish without further input. Anchor paragraph gaps to their message before the enclosing process. Restore surviving selection endpoints and direction if focus and selection permit. Release unclaimed blocks at the microtask checkpoint. Navigation and revocation end ownership.

Refresh paused [documents](../../internal/flower_ui/src/flowerReadingDocument.ts) from the first mounted row. At a root page boundary sample one same-leaf continuation before publication to retain a moving answer at row 41. Preserve earlier paging. Limit siblings to 160 even during tool autopaging. After a short initial page, fill only the remaining capacity so a prepend cannot evict the newest rows during tail refresh. Evict and restore member readers with their edge. Protect visible, focused, selected and manually expanded rows. Staging cannot evict published readers.

During unattended follow, anchor the latest mounted answer of the active turn/run, including cold provisional prose without a live draft. Keep its identity through settlement, not into the next execution. Measure the Markdown block and surviving trailing segment relative to the scrollport. Pure [turn folding](flower-turn-process-disclosure.md#placement-and-motion) moves earlier content down without moving the answer. Translate growth position, destination and velocity sample together. Neither a native clamp nor an unpainted intermediate height counts as travel.

At the start edge keep only the missing travel above the transcript. Release it once as overflow returns. If a trailing reference disappears or a progress lane exits at completion, retain only the range needed below the surviving text, even across a simultaneous fold. Measure actual content when the page fits. Growth spends this space. A later resize or navigation must not accumulate it. Keep both adjustments local to the viewport, including reduced motion. Never pace a manual disclosure as output or move a paused reader for automatic follow.

# Boundaries

Only physical sends advance attempts. Compaction can discard previews. Maintain draft visibility through promotion and settlement.

# Evidence

Sample the original paragraph and question every frame. Limit rebound and pure-fold drift to 1 CSS px. Include the Automation run progress lane, terminal heights 359 and 360, private cold opens, multiple tools, reference completion and the next tool-only run.

[Navigation](../../internal/envapp/ui_src/src/ui/FlowerSurface.sendLatest.browser.test.tsx), [hosts](../../internal/envapp/ui_src/src/ui/FlowerSurface.readingSequence.browser.test.tsx), [motion](../../internal/flower_ui/src/flowerScrollTail.test.ts), [selection](../../internal/envapp/ui_src/src/ui/FlowerSurface.assistantPublication.browser.test.tsx) and [desktop](../operations/flower-long-thread-gate.md#dense-edit-and-follow).
