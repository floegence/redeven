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
Preview four authorized tasks ordered by running, awaiting input, recent completed/failed/canceled, then queued. First response carries ≤4 later highlights. Remaining count expands inline and pages on demand. Hide empty inventory.

Retain actionable parent rows during reads/retries. Load visibly only without rows. Replace preview atomically from first page plus concurrent child changes.

One-line rows open detail directly (44px touch). Show circular portrait, name, trailing icon and localized status in tooltip/accessibility. Reserve a single-target capsule beside action title from summary through deferred load/error. Truncate without wrapping through touch/font changes. Creation title names action, capsule gives full name and tooltip. Show errors.

Only confirmed running children pulse, including operation capsules retaining recorded status. Count queued/waiting as active. Animate count only while running. Use solid dots in reduced motion/forced colors.

Only field reader fetches. Avoid header reads, polls, measurement loops and prefetch. Key bundled SVG by canonical `thread_id` alone. Never infer identity from aliases, titles, sidecars, fallback IDs or local state. Use unlinked portrait-free capsules for name-only, deferred or failed targets.

## Detail window
GET exactly `{ summary, current }` without paging. Follow [root/child transport](flower-live-timeline.md) for bounded unsent text and transient replacement. Detail owns Activity, navigation and queued input. [Floret](../ai/subagent-runtime.md#child-runtime) owns lifecycle. Stack facts, transcript and optional sibling footer with one centered fixed-width [progress pill](flower-output-progress.md#output-progress) outside transcript measurement.

While mounted remember open state and child per parent. Restore only that parent’s choice. Explicit close clears its open state.

Show portrait, name, status and elapsed in Floe title bar. For multiple tasks offer authorized title picker or side directory when maximized ≥48rem wide. Retain transcript and folds across layouts. Use arrows/Home/End to navigate, Escape to dismiss and refocus title. Separate selection fill/weight from focus.

Use [shared timeline](flower-streaming-stability.md#shared-conversation-presentation) for history and live content including original request, Markdown, attachments, [turn disclosures](flower-turn-process-disclosure.md), groups, failures and answer actions. Tooltip carries task description. Window owns layout/navigation. Scope reads, scroll, folds and actions by thread. Respect reduced motion on disclosure/switching.

# Boundaries

Embedded hosts anchor a separate task menu with empty text via SurfaceAnchoredLayer (local bounds/viewport, measured width, 6px gap). Shared presence disables exits and mask dismisses outside. Arrows/Home/End navigate, Escape restores focus. Preserve parent selection without polling, transcript copies or uncertain replay.

# Evidence

- `redeven:internal/envapp/ui_src/src/ui/FlowerSurface.subagentAppearance.browser.test.tsx` - Main and child transcript parity, task switching, motion and themes.
- `redeven:internal/envapp/ui_src/src/ui/FlowerSurface.readingSequence.browser.test.tsx` - Published main and child messages and deferred nested failures.
- `redeven:internal/envapp/ui_src/src/ui/FlowerSurface.subagentDisclosure.browser.test.tsx` - Task navigation and header metadata.
- `redeven:internal/envapp/ui_src/src/ui/FlowerSurface.subagentHeader.browser.test.tsx` - Direct task navigation.
- `redeven:internal/flower_ui/src/icons/FlowerSubagentIcon.tsx` - Generic subagent identity.
