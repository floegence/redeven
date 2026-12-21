---
type: UI Contract
title: Redi child task navigation and detail window
tags: [ai, flower, subagent_manage, ui]
lifecycle: contract
reviewed_at: "2026-12-16"
---
# Summary

Only authorized parent inventory enables SubAgent navigation. Canonical thread IDs choose portraits. Labels and operation records grant no access. Status cards never prefetch detail. The detail window observes a child without switching the selected parent conversation.

# Contract

## Task presentation
Preview four tasks ordered running, awaiting input, recent completed/failed/canceled, queued. Include ≤4 later highlights on first response. Remaining count expands inline on demand. Hide empty inventory.

Keep rows actionable through retries. Show loading only without rows. Replace preview atomically from first page plus concurrent changes.

Single-line rows open detail (44px touch). Show round portrait, name, trailing icon and localized tooltip/accessibility status. Reserve single-target capsule beside action through deferred load/error. Truncate across touch/font changes. Creation title names action, capsule gives full name and tooltip. Show errors.

Pulse confirmed running children only, including capsules preserving recorded status. Count queued/waiting as active. Animate count only while running. Use solid dots for reduced motion/forced colors.

Only field reader fetches. Avoid header reads, polls, measurement loops and prefetch. Key bundled SVG solely by canonical `thread_id`. Never infer from aliases, titles, sidecars, fallback IDs or local state. Omit portrait/link for name-only, deferred or failed targets.

## Detail window

GET exactly `{ summary, current }` without paging. Use [transport](flower-live-timeline.md) for bounded unsent text and transient replacement. Detail owns Activity, navigation and queued input, [Floret](../ai/subagent-runtime.md#child-runtime) lifecycle. Stack facts, transcript and optional sibling footer. Center one fixed-width [progress pill](flower-output-progress.md#output-progress) outside transcript measurement.

While mounted remember child and open state per parent. Close clears that parent’s open state.

Show portrait, name, status and elapsed in Floe title bar. For multiple tasks offer an authorized title picker or a side directory when maximized at ≥48rem. Retain transcript/folds across layouts. Arrows/Home/End navigate, Escape refocuses title. Separate selection fill/weight from focus.

Use [shared timeline](flower-streaming-stability.md#shared-conversation-presentation) for history/live request, Markdown, attachments, [turns](flower-turn-process-disclosure.md), groups, failures and answer actions. Tooltip describes task. Window owns layout/navigation. Scope reads, scroll, folds and actions by thread. Respect reduced motion.

# Boundaries

Embedded hosts use separate SurfaceAnchoredLayer task menu with empty text (local bounds/viewport, measured width, 6px gap). Shared presence disables exits. Mask dismisses outside. Arrows/Home/End navigate, Escape restores focus. No polling, transcript copies or uncertain replay.

# Evidence

- `redeven:internal/envapp/ui_src/src/ui/FlowerSurface.subagentAppearance.browser.test.tsx` - Transcript parity, switching, motion and themes.
- `redeven:internal/envapp/ui_src/src/ui/FlowerSurface.readingSequence.browser.test.tsx` - Publication and deferred nested failures.
- `redeven:internal/envapp/ui_src/src/ui/FlowerSurface.subagentDisclosure.browser.test.tsx` - Navigation and header metadata.
- `redeven:internal/envapp/ui_src/src/ui/FlowerSurface.subagentHeader.browser.test.tsx` - Direct navigation.
- `redeven:internal/flower_ui/src/icons/FlowerSubagentIcon.tsx` - Generic identity.
