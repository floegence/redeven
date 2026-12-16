---
type: UI Contract
title: Flower child task navigation and detail window
tags: [ai, flower, subagent_manage, ui]
lifecycle: contract
reviewed_at: "2026-12-16"
---
# Summary

Only the authorized parent task inventory enables SubAgent navigation. Canonical thread IDs choose portraits. Labels and operation records alone grant no access. The conversation status card shows task status without prefetching detail. The detail window observes the child without switching the selected parent conversation.

# Contract

## Task presentation
The status card previews four children. Running tasks come first, followed by tasks awaiting input, recent outcomes across completion, failure and cancellation, then queued tasks. The first directory response includes up to four authorized highlights from later pages. The remaining count expands inline and additional directory pages load on demand. Empty inventories occupy no space.

Available rows for the selected parent stay visible and actionable during directory reads and retries. A first-page response replaces the preview atomically with current membership and any child changes received during the read. Loading text appears only when a read has no rows to display.

Each child uses one line with a circular portrait, a name and a trailing status icon. The tooltip and accessible name include the localized status. The row opens detail in one action and provides a 44px touch target. For a single target, put portrait/name beside the action title. Reserve its line from the summary before deferred reads. Keep loading/errors there, truncate long names without wrapping and preserve geometry for touch/enlarged fonts. The creation title names the action. The capsule owns the full name and tooltip. Show creation errors.

Only confirmed running children have breathing dots. Queued/waiting count as active; animate the count only while any child runs. Operation capsules retain recorded status but stop breathing when the inventory no longer shows the child running. Use solid dots for reduced motion/forced colors.

The field reader alone reads; no header request, poll, measurement loop or prefetch. Choose bundled SVG by canonical `thread_id`; name-only, deferred or failed targets get a capsule, not an invented portrait or link. Never derive missing identity from sidecars, title, approval aliases, fallback IDs or local state.

## Detail window
GET returns exactly `{ summary, current }`, no paging query. Replace the live view using [root/child transport](flower-live-timeline.md) rules for bounded unsent text and transient frames. Detail owns Activity, child navigation and queued-input controls; [Floret](../ai/subagent-runtime.md#child-runtime) owns lifecycle. Stack facts, transcript and optional progress footer in flow. Center one fixed-width [progress pill](flower-output-progress.md#output-progress) in the sibling footer; it must not cover text or change transcript measurements.

The detail window's open state and selected child are independent per parent thread while the Surface is mounted. Navigating to another parent never opens its window implicitly; returning restores only that parent's prior selection. Explicitly closing the window clears that parent's open state.

Keep the portrait, task name, status and elapsed time in the Floe window title bar. With multiple tasks the title opens the authorized directory. Maximizing with at least 48rem of window width places that same directory beside the reader. Narrow and restored windows keep the picker. Switching layouts preserves the transcript and disclosure choices. Arrow keys, Home and End move among available rows. Escape dismisses the picker and returns focus to the title. Distinguish the selected row by its fill and label weight, independently of keyboard focus.

Render the child through the main conversation's [shared timeline](flower-streaming-stability.md#shared-conversation-presentation) for both published history and live output. Use the same message bodies, Markdown, attachments, [turn disclosures](flower-turn-process-disclosure.md), tool groups, failure counts and final answer actions. Show the original request in place. Keep task descriptions in the title tooltip. The window owns layout and navigation. Scope reads, scroll position, disclosure choices and permitted actions to the current thread. Respect reduced motion during disclosure and task switching.

# Boundaries

Embedded hosts provide a separate task menu anchored to their action control. Its empty state uses a text row. Published SurfaceAnchoredLayer measures local bounds/viewport, gap 6px; never estimate menu width. Shared presence animates and disables exits; overlay masking handles outside dismissal. Arrow/Home/End navigate; Escape restores focus. Never poll, change parent selection, persist a second transcript or replay uncertain effects.

# Evidence

- `redeven:internal/envapp/ui_src/src/ui/FlowerSurface.subagentAppearance.browser.test.tsx` - Main and child transcript parity, task switching, motion and themes.
- `redeven:internal/envapp/ui_src/src/ui/FlowerSurface.readingSequence.browser.test.tsx` - Published main and child messages and deferred nested failures.
- `redeven:internal/envapp/ui_src/src/ui/FlowerSurface.subagentDisclosure.browser.test.tsx` - Task navigation and header metadata.
- `redeven:internal/envapp/ui_src/src/ui/FlowerSurface.subagentHeader.browser.test.tsx` - Direct task navigation.
- `redeven:internal/flower_ui/src/icons/FlowerSubagentIcon.tsx` - Generic subagent identity.
