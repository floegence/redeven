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

Published Floe supplies 24px/44px targets, hollow 1px unchecked edge and filled check/minus, including disabled states. Center single-line controls; align descriptions to first line. Keep native labels, input identity, focus and scroll; metadata/actions are independent of selection.

## Icons

Use Floe's icon subpath and actual active/expanded state; hover changes ink, not selection. Plugins fills for its [destination](plugin-center-interaction.md) or open launcher; switching Environment is momentary. Redi keeps two short antennae, a recessed face and two paws. Use compact optical sizes at 16, 20 and 24 pixels, preserving geometry and distinct selected ink even in forced colors. Check live selection and contrast, not just SVG.

## Composer and layers

Light composer is no darker than canvas, with a quiet edge; dark uses lighter fill. Hover and [focus transfers](input-focus-boundaries.md) preserve fill/edge/ink/shadow. Keep a distinct forced-color edge, 8px page insets, ≥44px coarse targets and contextual editor identity. Empty native placeholder shows both localized shortcuts at ≥4.5:1 contrast.

Floe owns anchored layers, reversible inert exits and reduced motion. Keep hidden preview scroll and move controls between toolbar/More with owner, focus and anchor intact. `/compact` requests unfinished Goal continuation. Keep unavailable models visible/disabled and draft/search intact. Restore hidden Activity rail width before measuring; never size from zero.

# Boundaries

Use restrained static depth and short functional control motion. The progress disclosure remains clickable; failure and confirmation use static attention. Existing Workbench activation, wheel, text-selection, and preview/commit contracts remain authoritative.

# Evidence

- `redeven:internal/envapp/ui_src/src/ui/App.tsx` - Source.
- `redeven:internal/envapp/ui_src/src/ui/FlowerSurface.polish.browser.test.tsx` - Hidden-page geometry, shared material, focus, responsive layouts, reversal and reduced-motion acceptance.
- `redeven:internal/envapp/ui_src/src/ui/FlowerSurface.permissionStability.browser.test.tsx` - First-painted popup geometry, repeated focus transfers, captured page pixels, distinct mode icons, compact bottom inset and retained thread drafts.
