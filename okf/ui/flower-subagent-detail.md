---
type: UI Contract
title: Flower child task navigation and detail window
tags: [ai, flower, subagent_manage, ui]
lifecycle: contract
reviewed_at: "2026-12-09"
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

# Boundaries

Embedded hosts provide a separate task menu anchored to their action control. Its empty state uses a text row. Published SurfaceAnchoredLayer measures local bounds/viewport, gap 6px; never estimate menu width. Shared presence animates and disables exits; overlay masking handles outside dismissal. Arrow/Home/End navigate; Escape restores focus. Never poll, change parent selection, persist a second transcript or replay uncertain effects.

# Evidence

- `redeven:internal/envapp/ui_src/src/ui/FlowerSurface.subagentDisclosure.browser.test.tsx` - Tests.
- `redeven:internal/envapp/ui_src/src/ui/FlowerSurface.subagentHeader.browser.test.tsx` - Direct task navigation.
- `redeven:internal/flower_ui/src/icons/FlowerSubagentIcon.tsx` - Generic subagent identity.
