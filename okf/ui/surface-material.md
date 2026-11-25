---
type: UI Contract
title: Shared surface material
tags: [ui, desktop, flower, themes, performance]
lifecycle: contract
reviewed_at: "2026-11-25"
---
# Summary

Published Floe owns material and motion. Both first-party renderers set `theme.defaultSurfaceStyle: soft-neumorphic`; [published dependencies](../architecture/env-app-upstream-web-dependencies.md) own versions/registry requirements. Use released Button/Card/selection/progress/Dialog/FloatingWindow treatments; hover preserves selected fill/text.

# Contract

Business content stays flat.

## Checkbox states
Unchecked faces remain hollow with a visible 1px control edge; checked/mixed faces use primary fill and a check/minus. Disabled faces retain the distinction. Published Floe owns this recipe and 24px/44px pointer targets. Single-line faces center within those targets; description controls retain first-line alignment. Model names and choices share the published small-control row scale and native labels with stable inputs; metadata and edit/reset actions remain independent. Acceptance checks state shape/contrast, repeated selection, focus/scroll continuity and saved intent.

## Icons
Consume Floe's icons subpath: 24-unit rounded rails,1.5-unit strokes,13% idle faces/filled selection. Desktop Activity Bar/mobile tabs pass actual active/expanded state; hover changes ink only. Monitoring uses rounded pulse/soft area, Switch Environment opposing arrows, Web Services globe. The Plugins icon fills for the selected [plugin destination](plugin-center-interaction.md) or an expanded launcher; environment switching is momentary.

Flower's five petals meet beneath the yellow center. Navigation follows host size/state with outlined idle and filled selected petals/seams; geometry stays stable, brand/Workbench artwork unchanged. Detail masks reveal actual theme surface; forced colors use system ink. Verify live selection/disclosure/mobile editor retention and seam/icon contrast, not static SVG alone.

## Composer and layers

In light themes the dedicated, editable chat composer stays at least as bright as its canvas, including while a thread runs. A quiet Floe line defines it on white. In dark themes a lighter fill separates the composer without an outline. Hover and [focus transfers](input-focus-boundaries.md) leave the fill, edge, shadow and text unchanged. Increased contrast and system colors retain a distinct, stable edge. Plus attachment leads; permission is unframed text/mode icon with focus underline. Dedicated pages keep equal 8 px side/bottom insets, concentric Send and shared chat/approval/input geometry; coarse targets at least 44 px. Companions keep their existing treatment and editor identity.

The dedicated composer's native placeholder keeps both localized send and queue shortcuts visible when empty. Use smaller, secondary text than the draft, with at least 4.5:1 contrast against the writing surface at rest and on hover. Contextual instructions and typed text keep their own hierarchy.

Published popover/presence owns all composer layers; exits inert immediately and reversible. Preserve hover context content/scroll while hidden. Slash rows use wrapped localized descriptions; one `/compact` requests unfinished Goal continuation via pointer/keyboard.

Model/permission controls retain owner across toolbar/More. Floe clamps and chooses side before paint, flips travel/origin together and honors reduced motion. Eye/ShieldCheck/Unlock map to modes. Moving open controls preserves focus and anchor. Unavailable models stay visible but disabled; no replacement setup or lost draft/search. Hidden Activity retains transcript/toolbar allocation; restore rail width before layout, never size from hidden zero width.

# Boundaries

Use restrained static depth and short functional control motion. The progress disclosure remains clickable; failure and confirmation use static attention. Existing Workbench activation, wheel, text-selection, and preview/commit contracts remain authoritative.

# Evidence

- `redeven:internal/envapp/ui_src/src/ui/App.tsx` - Source.
- `redeven:internal/envapp/ui_src/src/ui/FlowerSurface.polish.browser.test.tsx` - Hidden-page geometry, shared material, focus, responsive layouts, reversal and reduced-motion acceptance.
- `redeven:internal/envapp/ui_src/src/ui/FlowerSurface.permissionStability.browser.test.tsx` - First-painted popup geometry, repeated focus transfers, captured page pixels, distinct mode icons, compact bottom inset and retained thread drafts.
