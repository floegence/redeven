---
type: UI Contract
title: Shared surface material
tags: [ui, desktop, flower, themes, performance]
lifecycle: contract
reviewed_at: "2026-11-25"
---
# Summary

Published Floe owns material and motion. Both renderers set `theme.defaultSurfaceStyle: soft-neumorphic`. [Dependency rules](../architecture/env-app-upstream-web-dependencies.md) define versions and registry. Use released Button/Card/selection/progress/Dialog/FloatingWindow treatments. Hover preserves selected fill/text.

# Contract

Business content stays flat.

## Checkbox states

Use Floe 24px/44px targets, hollow 1px unchecked edge and filled check/minus even disabled. Center single lines, align descriptions to first line. Preserve native labels, input identity, focus and scroll. Separate metadata/actions from selection.

## Icons

Use Floe icon subpath and actual active/expanded state. Hover changes ink only. Fill Plugins for [destination](plugin-center-interaction.md) or open launcher. Environment switch is momentary. Preserve Redi’s short antennae, recessed face, two paws and distinct selection at 16/20/24px even in forced colors. Verify live contrast/selection.

## Composer and layers

Use quiet edge and fill no darker than light canvas, lighter on dark. Preserve fill/edge/ink/shadow on hover and [focus](input-focus-boundaries.md). Keep forced-color edge, 8px page insets, ≥44px coarse targets and editor identity. Empty native placeholder shows both localized shortcuts at ≥4.5:1.

Floe owns anchored layers, reversible inert exits and reduced motion. Preserve hidden preview scroll and toolbar/More owner, focus and anchor on moves. `/compact` requests unfinished Goal continuation. Keep unavailable models disabled and visible, retaining draft/search. Restore hidden Activity rail width before measuring. Never size from zero.

# Boundaries

Use subtle static depth and short functional motion. Keep progress clickable, failure/confirmation static. Preserve Workbench activation, wheel, selection and preview/commit.

# Evidence

- `redeven:internal/envapp/ui_src/src/ui/App.tsx` - Source.
- `redeven:internal/envapp/ui_src/src/ui/FlowerSurface.polish.browser.test.tsx` - Hidden geometry, material, focus, resize, reversal and reduced motion.
- `redeven:internal/envapp/ui_src/src/ui/FlowerSurface.permissionStability.browser.test.tsx` - Initial popup, focus transfers, page pixels, mode icons, compact inset and drafts.
