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

[Plugin generation](../ai/flower-plugin-generation.md) owns delivery and [host boundary](../architecture/redevplugin-boundary.md#frozen-visual-comments) trusted selection/coordinates. First mark opens nonmodal 344 × 328 CSS px editor, constrained and clear of bounds where possible. Title drag can overlap conversation but never draws. A canvas stroke may finish over editor. Further marks/pin selection/undo do not move or hide it. Add region/New comment hide for placement; a mark or Write comment returns. Count opens detailed review, closing it returns to editor. Fresh review chooses initial bounds.

Explicit toolbar mode; restored drafts wait for resume. Live hover shows DOM bounds/tag/dimensions and invalidates with frame/geometry. Inspection, image controls and pins use arrow, editor caret. Intercept through capture/decode/review. Close, Discard or Escape anywhere restores plugin input and clears screenshot, regions, text and structural history, aborting/fencing capture. Up to 20 structural snapshots preserve descriptions of surviving IDs. Review swaps within existing 44 px desktop/48 px narrow bar; inactive controls inert, frame geometry fixed.

Floe owns motion/clamp/drag and retains content through exit. Hover bounds interpolate; drag tracks pointer. Preserve release geometry through decode; frozen canvas enters opaque and thumbnail retains prior export until ready. Reduced motion disables transitions, never changes ownership/inclusion.

Desktop samples first trusted rectangle before its outline (on release if before first hover), then commits released bounds. Entry/hover do not capture. Browser samples on release, isolating visible preview if supported. Transparent annotation layer queues marks and retains a held drag even if PNG becomes ready mid-gesture. One undo per region. Failed/discarded/changed source cannot attach to another image; typing never reloads.

Click pin selects, drag from pin places another. On macOS capture-loss before mouse-up still commits once on image release; real cancellation never commits. Cmd/Ctrl+Z structural undo after autofocus, Shift redo. While typing keep native undo until original description, and other editors keep their keys. Published Host checks original-pixel coordinates across 20 rectangles, third through twentieth from pins.

One description per grouped regions, all comments need text to send. Add extends current; New starts next. A restored text-only draft can get its first mark. Uncropped thumbnail, scrolling removable region chips and text tabs preserve writing width and fit scale. Detail owns version/zoom/pan/region editing/removal/single-region retake or upload. Coordinate tooltips and 44 px mobile controls.

Queue exact reviewed image/numbered refs via same-thread outbox, independent of ordinary resources/composer. Historical artifact survives resize/placement/reload; never retarget live. Only authenticated drafts persist. Submission guards permissions/storage/input and never replays unknown. Selectors/text grant no effects; source/install remain explicit. Failed save blocks departure; delete clears after close.

# Boundaries

[Plugin creation](plugin-creation-interaction.md) owns durable drafts, preview
selection and installation. ReDevPlugin owns trusted visual-selection events;
Redeven owns reviewed image/region evidence and Flower submission. Comments
never authorize plugin execution or replay an uncertain submission.

# Evidence

`desktop/scripts/check-plugin-comment-native-input.mjs <runtime-bundle> <evidence-directory>` requires macOS native input permission and a foreground isolated Electron Env App. Six overlapping CoreGraphics drags verify image coordinates, placement, undo/redo and reload; CDP alone misses capture-loss ordering.

`PluginCommentCanvas.browser.test.tsx` verifies entrance-frame input and exit release. `PluginCanvasWorkflow.browser.test.tsx` checks grouped WebGL regions, editing, migration, mobile and model-bound payload. `TestAuthorCommentInteractionBrowser` covers published Host hover, rapid selection, motion/geometry and submission with a fixture callback.
