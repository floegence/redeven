---
type: UI Contract
title: Plugin visual comments
tags: [ui, plugins, authoring, comments]
lifecycle: contract
reviewed_at: "2026-11-17"
---
# Summary

Visual comments attach one description to one or more regions of a frozen plugin
preview. Review preserves exact artifact identity, running-frame geometry and
unsent text; the author explicitly decides what to submit or discard.

# Contract

[Plugin generation](../ai/flower-plugin-generation.md) owns annotated screenshot delivery; the [host boundary](../architecture/redevplugin-boundary.md#frozen-visual-comments) owns trusted selection events, immutable image/DOM coordinates and capture validation. The compact editor stays within the preview, beside the active region, and avoids marked content where space permits. Drawing another rectangle directly while the editor is open collapses it for continuous placement. While it is closed, **Write comment** in the existing header reopens the current description at the active region and focuses the text field. Clicking a pin opens its region; the comment count opens the full review. Explicit Add region and New comment return to editing on placement. Neither layout remounts the iframe. Busy Send preserves card height. Accepted submission returns narrow layouts to the conversation.

A labeled action in the existing project toolbar enters comment mode explicitly; restored drafts remain inactive until resumed. Live mode shows matching DOM bounds, tag and dimensions before selection. Inspection, image selection, numbered pins, resizing, panning and review buttons use an arrow cursor; editors retain the caret. Input interception stays active during capture/decode and frozen review. Discard and Escape (from canvas, editor, detail review or iframe) exit directly, abort capture and clear this review's screenshot, comments and undo/redo history. Late capture results cannot revive it. Closing only the compact editor retains the current review. Structural history holds at most 20 snapshots; undo/redo preserves descriptions on surviving comment identities, while typing keeps native undo. No separate comment row consumes preview height: ordinary and review controls crossfade within the same 44px desktop / 48px narrow header, with inactive controls inert and iframe geometry unchanged.

Comment visuals use Floe motion tokens and shared floating presence. Cards retain their last visible content through exit rather than disappearing on unmount; moving between selected objects interpolates card position. Hover outlines stay mounted and interpolate geometry in 100ms. Frozen images decode before presentation and accept pointer input immediately on mount, including the entrance frame; only exiting images stop receiving input. A delayed animation frame must never drop a completed drag. Thumbnail updates retain the preceding annotated image until the next export is ready. Contextual canvas guidance fades in when relevant. Reduced-motion preferences remove these transitions. Animation never changes input ownership or screenshot inclusion.

While the first screenshot is pending, further completed drags on the same frame are kept in order, with one undo step each. A transparent Floe annotation surface keeps a held drag through release even if the PNG becomes ready mid-gesture. Changing regions or descriptions never reloads the frozen source. Discard, a failed capture or a changed source cannot attach waiting rectangles to another image.

In the frozen preview a completed click on a numbered pin selects its region; dragging from that same pin creates a new rectangle. Native mouse capture can end before mouse-up on macOS. Release over the image commits once, even in that order; actual pointer cancellation never commits. Ctrl/Cmd+Z undoes the latest structural edit even if the comment editor received automatic focus. Shift adds redo. While typing, the editor retains native text undo until it returns to the description before the edit. Shortcuts in other editors remain local to them. The published-host qualification checks original-image coordinates for 20 consecutive rectangles, including the third through twentieth starting on a pin.

A comment owns one description and one or more image regions. Further canvas clicks/drags and Add region extend the selected comment; New comment explicitly starts another description on the next placement. Users may place regions before writing, but every independent comment needs text to send. In the compact editor the uncropped screenshot itself opens detail review; its button fits the image, with a corner expand icon and an accessible name. Removable region chips sit beside it, leaving the full width for typing. Text tabs switch between independent comments without repeating region numbers in the heading. Floe avoids all selected bounds using measured card size; when space is insufficient it minimizes overlap within the visible boundary. Fit rendering uses the full viewport without reserving scrollbar width, preserving the live frame's scale. Detail review supports region editing, independent comments, removal, retake/upload for a single region, zoom and pan. A retained draft without a region receives its first placement without losing text. Coordinates stay in tooltips; version and zoom belong to detailed review. Mobile toolbar controls use 44px targets.

Same-thread durable outbox queues independently of ordinary composer, including active runs. Submit only explicitly reviewed visual context; repair/comments inherit no unrelated resources. Unknown/pending never resubmits; permission/storage/input/admission guards apply. Selectors/text remain untrusted and source/build/install approval stays explicit. Persist only authenticated-draft text. Live hover invalidates on frame/geometry changes. Captured comments retain their historical image and artifact identity through resize, editor collapse and reload until explicit mode exit; Send uses those exact bytes and matching numbered references, never silently retargets the latest preview. Persistence errors block leaving; deletion clears snapshots after close.

# Boundaries

[Plugin creation](plugin-creation-interaction.md) owns durable drafts, preview
selection and installation. ReDevPlugin owns trusted visual-selection events;
Redeven owns reviewed image/region evidence and Flower submission. Comments
never authorize plugin execution or replay an uncertain submission.

# Evidence

On macOS, `desktop/scripts/check-plugin-comment-native-input.mjs <runtime-bundle> <evidence-directory>` drives six overlapping rectangles with CoreGraphics in an isolated Electron window running the full Env App. It checks final image coordinates, card placement, undo/redo and recovery after reload. Run explicitly with native input permission and the test window in front. CDP mouse input alone does not reproduce native capture-loss ordering.

`PluginCommentCanvas.browser.test.tsx` holds the entrance frame while real pointer input completes a region and verifies immediate input release on exit. `PluginCanvasWorkflow.browser.test.tsx` verifies grouped and independent WebGL image comments, shared descriptions, region removal/undo, direct Escape/discard, legacy migration, persistence, mobile layouts and model-visible image/metadata correspondence; `TestAuthorCommentInteractionBrowser` verifies real Host DOM hover, rapid initial/repeated pointer selection, intermediate motion frames, stable iframe geometry, reduced motion and the model-bound submission payload through the product UI (fixture submission callback).
