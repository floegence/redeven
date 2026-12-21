---
type: Architecture Contract
title: Redi computer viewer presentation
tags: [ui, flower, computer-use, media]
lifecycle: contract
reviewed_at: "2026-12-16"
---
# Summary

Floe owns Stage geometry and launcher controls. Redi shows canonical status and decoded media without granting target or execution rights. Recover interrupted/private frames without borrowing images. Only the media contract governs authorization and sampling.

# Contract

Use Floe FloatingWindow. Center full-width proportional captures with notices outside.

Match live computer_view by thread/turn/run/target. Retain geometry, visibility and public pixels across ReadingTail eviction/model waits. Detail optional. Bind private control to pending interaction. Hide until reopened. Close once on completion. Show saved captures only in history.

Separate decoded/requested FPS. Keep busy viewers live. Mark only interrupted in-scope public frames stale. Drop pixels and late decodes on close, scope change, takeover, revocation or private disconnect.

## Browser pointer

Optional public `viewport_key` binds document and capture geometry. After CDP mouse acknowledgement send normalized top-level `pointer` points to one viewer via transient pixel-free `computer.frame`. Share sampler sequence. Skip decode, FPS, history and model screenshots. Bound and coalesce motion independently of pending images. Clear on scope/viewport change. Never replay on reopen.

Align a noninteractive interpolation/click overlay to the unmodified image in the dark viewer. Pulses confirm delivery only. Reading, keyboard and private control create no gestures.

## Native window preview

Local Desktop coalesces resize over 120 ms at ≤15 FPS. ScreenCaptureKit sends one window’s IOSurface to Metal. Helper follows its control header with bounded JPEG. Runtime validates target/dimensions/digest, retaining frames transiently. Upload decoded bitmaps via WebGL2 with image fallback. Model, private, remote and unsupported paths keep PNG.

One viewer follows [verified attached windows](../ai/computer-use-desktop.md#native-presentation). Surface changes invalidate coordinates. Hide/close stops sampling and frees display resources. Disabling feedback clears native outline and pointer. Resize/reopen never replay input.

# Boundaries

Floe owns focus and gestures. Bind status to canonical thread/run.

# Evidence

- `redeven:internal/envapp/ui_src/src/ui/FlowerComputerStage.window.browser.test.tsx`
- `redeven:internal/flower_ui/src/FlowerComputerStage.tsx`
