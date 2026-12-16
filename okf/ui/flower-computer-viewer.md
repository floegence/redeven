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

Use Floe FloatingWindow for drag, resize, maximize and close. Center proportional full-width screenshot with notices outside.

Match live computer_view to thread/turn/run/target. Preserve geometry, visibility and decoded public pixels through ReadingTail eviction and model waits. Detail optional. Bind private control to pending interaction. Stay hidden until reopened. Close once on completion. Show retained captures only in history.

Separate decoded/requested FPS. Busy keeps viewer alive. Mark only interrupted in-scope public frames stale. Discard pixels and late decodes on close, scope change, takeover, revocation or private disconnect.

# Boundaries

Floe owns geometry, focus and gestures. Match status to canonical thread/run facts. Execution and authorization belong outside the viewer.

# Evidence

- `redeven:internal/envapp/ui_src/src/ui/FlowerComputerStage.window.browser.test.tsx` - Tests.
- `redeven:internal/flower_ui/src/FlowerComputerStage.tsx` - Source.
