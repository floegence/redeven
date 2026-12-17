---
type: Architecture Contract
title: Flower computer viewer presentation
tags: [ui, flower, computer-use, media]
lifecycle: contract
reviewed_at: "2026-12-16"
---
# Summary

Floe owns Stage geometry/launcher; Flower projects canonical status and decoded media. Viewing, moving, closing or restoring grants no target/execution authority. Interrupted/private frames retain recovery and cannot borrow unrelated images. The media contract remains the sole authorization/sampling owner.

# Contract

Use Floe FloatingWindow for drag, resize, maximize and close. Center proportional full-width screenshot with notices outside.

Match live computer_view to thread/turn/run/target. Preserve geometry, visibility and decoded public pixels through ReadingTail eviction and model waits. Detail optional. Bind private control to pending interaction. Stay hidden until reopened. Close once on completion. Show retained captures only in history.

Separate decoded/requested FPS. Busy keeps viewer alive. Mark only interrupted in-scope public frames stale. Discard pixels and late decodes on close, scope change, takeover, revocation or private disconnect.

## Browser pointer

Public live frames may include an opaque `viewport_key` for a single document and measured capture geometry. The controller emits normalized top-level points only after CDP mouse acknowledgement. An individual viewer receives these short-lived `computer.frame` records with `pointer` and no pixels. They share the sampler sequence, bypass image decoding and FPS accounting, and never enter history or model screenshots. The observer bounds queued samples and coalesces motion independently of the pending image. Scope or viewport changes clear feedback. Reopening starts without replay.

The dark viewer paints the page unmodified. Interpolation and click feedback run on a noninteractive overlay aligned to the decoded image. A pulse denotes input delivery only. Reading, keyboard input and private control do not create pointer gestures.

## Native window preview

The local Desktop viewer coalesces size changes over 120 ms and caps native display at 15 FPS. ScreenCaptureKit supplies a single-window IOSurface to Metal. The helper sends a bounded JPEG after its control header. Runtime checks the active target, dimensions and digest and retains only transient viewer frames. WebGL2 uploads decoded bitmaps, with image fallback on unsupported contexts. This path still encodes and decodes JPEG. Model, private, remote and unsupported capture paths retain PNG.

A single viewer follows [verified attached windows](../ai/computer-use-desktop.md#native-presentation). Surface transitions invalidate old pointer coordinates. Hiding or closing cancels sampling and releases display resources. Disabling feedback clears both the native outline and viewer pointer. Resizing and reopening never replay input.

# Boundaries

Floe owns geometry, focus and gestures. Match status to canonical thread/run facts. Execution and authorization belong outside the viewer.

# Evidence

- `redeven:internal/envapp/ui_src/src/ui/FlowerComputerStage.window.browser.test.tsx` - Tests.
- `redeven:internal/flower_ui/src/FlowerComputerStage.tsx` - Source.
