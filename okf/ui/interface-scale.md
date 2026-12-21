---
type: UI Contract
title: Shared interface scale
tags: [ui, flower, desktop, accessibility, typography]
lifecycle: contract
reviewed_at: "2026-11-01"
---
# Summary

Floe supplies type, control and spacing tokens. Redeven maps semantic roles without root scaling or density controls. Desktop uses 13px body/controls, 12px supporting and 11px captions. Measure published components after font load and record source/package, font, root, DPR and zoom.

# Contract

## Type roles and boundaries
Both hosts bundle Inter Variable and shared fallbacks. Use published guidance, error, label and dialog roles. Users control root size, zoom and magnification. [Transcript scale](flower-message-appearance.md)

## Controls and layout density
Use 28px desktop inline actions, 32px primary actions/fields and 30px rows (32px terminal navigator). [Settings](runtime-settings.md#controls-and-stable-interaction) fields use `--floe-radius-field`. Button `size` owns height, padding, radius and type without class overrides. Use `icon` for squares, `md` for text, `lg` for 36px. Coarse pointers require 44px rows/targets, 14px body and ≥16px fields. Focus changes border color only.

At 434px/758px fit identical mixed-script Markdown within 90% of frozen height. Verify CSS dimensions beyond screenshots.

# Boundaries

Preserve Redi drafts, access, approvals, focus and command copy, plus Workbench wheel, selection and floating coordinates.

# Evidence

- `redeven:internal/envapp/ui_src/src/ui/BodyTypography.browser.test.tsx` - Tests.
