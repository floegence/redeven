---
type: Architecture Contract
title: Flower computer viewer presentation
tags: [ui, flower, computer-use, media]
lifecycle: contract
reviewed_at: "2026-12-15"
---
# Summary

Floe owns Stage geometry/launcher; Flower projects canonical status and decoded media. Viewing, moving, closing or restoring grants no target/execution authority. Interrupted/private frames retain recovery and cannot borrow unrelated images. The media contract remains the sole authorization/sampling owner.

# Contract

Floe FloatingWindow supplies drag, resize, maximize and close. Center and fit the screenshot proportionally across the full width, with notices outside.

Match live computer_view to thread, turn, run and target. ReadingTail eviction and model waits preserve geometry, visibility and decoded public pixels. Timeline details are optional. Private control follows the pending interaction. Hidden stays hidden until reopened. Completion closes once. History shows retained captures only.

Measure decoded FPS separately from requested FPS. Busy signals keep the viewer alive. Only interrupted public frames in scope may stay visible as stale. Discard pixels and late decodes on close, scope change, takeover, revocation or private disconnect.

# Boundaries

The viewer cannot authorize actions or own execution lifecycle. Published Floe remains the only geometry, focus and gesture owner; product status comes from matching canonical thread/run facts.

# Evidence

- `redeven:internal/envapp/ui_src/src/ui/FlowerComputerStage.window.browser.test.tsx` - Tests.
- `redeven:internal/flower_ui/src/FlowerComputerStage.tsx` - Source.
