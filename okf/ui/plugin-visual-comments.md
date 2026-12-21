---
type: UI Contract
title: Plugin visual comments
tags: [ui, plugins, authoring, comments]
lifecycle: contract
reviewed_at: "2026-11-18"
---
# Summary

Visual comments attach one description to one or more regions of a frozen plugin
preview. Review preserves exact artifact identity, running-frame geometry and
unsent text; the author explicitly decides what to submit or discard. Numbered
marks remain tied to the captured pixels, not the current live frame.

# Contract

[Generation](../ai/flower-plugin-generation.md) owns delivery, [host](../architecture/redevplugin-boundary.md#frozen-visual-comments) trusted selection/coordinates. First mark opens constrained nonmodal 344 × 328 CSS px editor clear of marks where possible. Title drag may overlap chat without drawing. Strokes may finish over editor. Further marks, selection and undo preserve placement. Add region/New comment hide editor until mark or Write comment. Count opens detail. Closing restores editor. Fresh review resets bounds.

Enter toolbar mode explicitly. Resume restored drafts manually. Hover shows DOM bounds/tag/size until frame or geometry changes. Use arrows over inspection, controls and pins, caret in editor. Intercept through capture/decode/review. Close, Discard or Escape anywhere aborts/fences capture, restores plugin input and clears screenshot, marks, text and history. Keep ≤20 structural snapshots preserving surviving descriptions. Swap review in 44 px desktop/48 px narrow bar with inert inactive controls and fixed frame.

Floe owns motion/clamp/drag and retains exit content. Interpolate hover, track drag, preserve released bounds through decode. Enter frozen canvas opaque and keep previous thumbnail until ready. Reduced motion disables only transitions.

Desktop samples first trusted rectangle before outline (on release if earlier than hover), committing released bounds. Never capture on entry/hover. Browser samples on release, isolating visible preview where supported. Transparent layer queues marks and keeps held drag across PNG readiness. Undo per region. Failed/discarded/changed sources never attach elsewhere. Typing never reloads.

Click pin to select, drag to add. On macOS mouse capture loss still commits once on image release, cancellation never does. Cmd/Ctrl+Z undoes structure after autofocus, Shift redoes. Preserve native undo back to original description when typing and other editors’ keys. Published Host checks original pixels for 20 rectangles, last 18 from pins.

Require text per comment group to send. Add extends current, New starts next. Allow first mark on restored text-only draft. Keep uncropped thumbnail, scrolling removable chips and text tabs at stable writing width/fit. Detail owns version, zoom, pan, region editing/removal and single-region retake/upload. Show coordinate tooltips and 44 px mobile controls.

Queue reviewed image/numbered references via same-thread outbox independently of ordinary resources/composer. Preserve historical artifact across resize, placement and reload. Persist authenticated drafts only. Check permissions/storage/input. Never replay unknowns. Selectors/text grant no effects. Source/install remain explicit. Failed save blocks exit. Delete clears after close.

# Boundaries

[Creation](plugin-creation-interaction.md) owns durable drafts, preview and installation. ReDevPlugin supplies trusted events. Redeven owns reviewed evidence and Redi submission. Comments grant no execution.

# Evidence

`desktop/scripts/check-plugin-comment-native-input.mjs <runtime-bundle> <evidence-directory>` needs macOS native input permission and isolated foreground Electron Env App. Six overlapping CoreGraphics drags check coordinates, placement, undo/redo and reload. CDP misses capture loss.

`AppCommentCanvas.browser.test.tsx` checks entry/exit input. `AppCanvasWorkflow.browser.test.tsx` covers grouped WebGL marks, edits, migration, mobile and payload. `TestAuthorCommentInteractionBrowser` checks Host hover, rapid selection, motion, geometry and fixture submission.
