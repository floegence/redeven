---
type: UI Contract
title: Flower child task navigation and detail window
tags: [ai, flower, subagent_manage, ui]
lifecycle: contract
reviewed_at: "2026-11-21"
---
# Summary

Only the authorized parent task inventory enables SubAgent navigation. Canonical thread IDs choose portraits; labels and operation records alone grant no access. The header shows compact task status without prefetching detail. The detail window observes the child without switching the selected parent conversation.

# Contract

## Task presentation
The parent header is one accessible button (≥44px touch). Show up to three circular canonical portraits, 16px at default scale in the full-page header, plus a plain `+N`; dropdown/detail use their own sizes. For a single target, put portrait/name beside the action title. Reserve its line from the summary before deferred reads; keep loading/errors there, truncate long names without wrapping and preserve geometry for touch/enlarged fonts. Creation title is action only; the capsule owns full name/tooltip. Show creation errors.

Only confirmed running children have breathing dots. Queued/waiting count as active; animate the count only while any child runs. Operation capsules retain recorded status but stop breathing when the inventory no longer shows the child running. Use solid dots for reduced motion/forced colors.

The field reader alone reads; no header request, poll, measurement loop or prefetch. Choose bundled SVG by canonical `thread_id`; name-only, deferred or failed targets get a capsule, not an invented portrait or link. Never derive missing identity from sidecars, title, approval aliases, fallback IDs or local state.

## Detail window
GET returns exactly `{ summary, current }`, no paging query. Replace the live view using [root/child transport](flower-live-timeline.md) rules for bounded unsent text and transient frames. Detail owns Activity, child navigation and queued-input controls; [Floret](../ai/subagent-runtime.md#child-runtime) owns lifecycle. Stack facts, transcript and optional progress footer in flow. Center one fixed-width [progress pill](flower-output-progress.md#output-progress) in the sibling footer; it must not cover text or change transcript measurements.

# Boundaries

List tasks only. Empty and embedded triggers use the foreground-colored compact rounded robot outline with antenna/paired eyes and control-owned accessible name; keep canonical stacks for existing agents. Empty list: text row, no illustration/card. Published SurfaceAnchoredLayer measures local bounds/viewport, gap 6px; never estimate menu width. Shared presence animates and disables exits; overlay masking handles outside dismissal. Arrow/Home/End navigate; Escape restores focus. Never poll, change parent selection, persist a second transcript or replay uncertain effects.

# Evidence

- `redeven:internal/envapp/ui_src/src/ui/FlowerSurface.subagentDisclosure.browser.test.tsx` - Tests.
- `redeven:internal/flower_ui/src/SubagentAvatarStack.tsx` - Source.
- `redeven:internal/flower_ui/src/icons/FlowerSubagentIcon.tsx` - Generic subagent identity.
