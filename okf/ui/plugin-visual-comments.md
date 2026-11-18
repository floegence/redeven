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
unsent text; the author explicitly decides what to submit or discard.

# Contract

[Plugin generation](../ai/flower-plugin-generation.md) owns annotated screenshot delivery; the [host boundary](../architecture/redevplugin-boundary.md#frozen-visual-comments) owns trusted selection events and immutable image/DOM coordinates. The first selection opens a nonmodal 344 × 328 CSS pixel window, constrained on small screens. It starts clear of the first target where space permits. Its title bar moves it anywhere in the visible workspace, including over the conversation. Further marks, pin selection and undo/redo never move, resize or hide the open window. A stroke started on the canvas can finish over the window; dragging the title never draws. The window is excluded from capture. Closing just the window keeps the draft; **Write comment** restores its position and focuses the description. Explicit Add region and New comment temporarily clear the canvas for a placement, then reopen the editor. The comment count opens detailed review. Exit and accepted submission dismiss the window; a fresh review chooses a new initial position.

A labeled action in the existing project toolbar enters comment mode explicitly; restored drafts remain inactive until resumed. Live mode shows matching DOM bounds, tag and dimensions before selection. Inspection, image selection, numbered pins, resizing, panning and review buttons use an arrow cursor; editors retain the caret. Input interception stays active during capture/decode and frozen review. Discard and Escape (from canvas, editor, detail review or iframe) exit directly, abort capture and clear this review's screenshot, comments and undo/redo history. Late capture results cannot revive it. Closing only the compact editor retains the current review. Structural history holds at most 20 snapshots; undo/redo preserves descriptions on surviving comment identities, while typing keeps native undo. No separate comment row consumes preview height: ordinary and review controls crossfade within the same 44px desktop / 48px narrow header, with inactive controls inert and iframe geometry unchanged.

Floe owns window motion, drag capture and viewport clamping. The window retains its last content through exit. DOM hover bounds interpolate; a drag outline follows the pointer directly. Release keeps the selected geometry visible through image decoding; the frozen canvas takes over at full opacity. Thumbnails retain the preceding annotated image until the next export is ready. Reduced-motion preferences remove transitions. Animation never changes input ownership or screenshot inclusion.

Desktop samples once on the first trusted rectangular drag, before showing its outline, and displays that sampled scene behind the drag. Release supplies the final bounds. A drag completed before its first hover update samples on release. Entering the mode and ordinary DOM hover never take a screenshot. Browsers request capture on release and isolate the preview element when supported and fully visible. A transparent Floe annotation surface paints pending selections in order and keeps a held drag through release even if the PNG becomes ready mid-gesture. Each region gets one undo step. Changing descriptions never reloads the source. Discard, a failed capture or a changed source cannot attach waiting rectangles to another image.

In the frozen preview a completed click on a numbered pin selects its region; dragging from that same pin creates a new rectangle. Native mouse capture can end before mouse-up on macOS. Release over the image commits once, even in that order; actual pointer cancellation never commits. Ctrl/Cmd+Z undoes the latest structural edit even if the comment editor received automatic focus. Shift adds redo. While typing, the editor retains native text undo until it returns to the description before the edit. Shortcuts in other editors remain local to them. The published-host qualification checks original-image coordinates for 20 consecutive rectangles, including the third through twentieth starting on a pin.

A comment owns one description and one or more image regions. Further canvas clicks/drags and Add region extend the selected comment; New comment starts another description on the next placement. Users may place regions before writing; every independent comment needs text to send. The uncropped thumbnail opens detail review. Removable region chips scroll beside it to reveal the current marker, leaving the full width for typing. Text tabs switch comments without repeating region numbers in the heading. Fit rendering preserves the live frame's scale. Detail review supports region editing, independent comments, removal, retake/upload for a single region, zoom and pan. A retained draft without a region receives its first placement without losing text. Coordinates stay in tooltips; version and zoom belong to detailed review. Mobile toolbar controls use 44px targets.

Same-thread durable outbox queues independently of ordinary composer, including active runs. Submit only explicitly reviewed visual context; repair/comments inherit no unrelated resources. Unknown/pending never resubmits; permission/storage/input/admission guards apply. Selectors/text remain untrusted and source/build/install approval stays explicit. Persist only authenticated-draft text. Live hover invalidates on frame/geometry changes. Captured comments retain their historical image and artifact identity through resize, editor collapse and reload until explicit mode exit; Send uses those exact bytes and matching numbered references, never silently retargets the latest preview. Persistence errors block leaving; deletion clears snapshots after close.

# Boundaries

[Plugin creation](plugin-creation-interaction.md) owns durable drafts, preview
selection and installation. ReDevPlugin owns trusted visual-selection events;
Redeven owns reviewed image/region evidence and Flower submission. Comments
never authorize plugin execution or replay an uncertain submission.

# Evidence

On macOS, `desktop/scripts/check-plugin-comment-native-input.mjs <runtime-bundle> <evidence-directory>` drives six overlapping rectangles with CoreGraphics in an isolated Electron window running the full Env App. It checks final image coordinates, card placement, undo/redo and recovery after reload. Run explicitly with native input permission and the test window in front. CDP mouse input alone does not reproduce native capture-loss ordering.

`PluginCommentCanvas.browser.test.tsx` holds the entrance frame while real pointer input completes a region and verifies immediate input release on exit. `PluginCanvasWorkflow.browser.test.tsx` verifies grouped and independent WebGL image comments, shared descriptions, region removal/undo, direct Escape/discard, legacy migration, persistence, mobile layouts and model-visible image/metadata correspondence; `TestAuthorCommentInteractionBrowser` verifies real Host DOM hover, rapid initial/repeated pointer selection, intermediate motion frames, stable iframe geometry, reduced motion and the model-bound submission payload through the product UI (fixture submission callback).
