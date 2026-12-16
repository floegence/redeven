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
Both hosts bundle Inter Variable and shared script fallbacks. Use published guidance, error, label and dialog roles. Leave root size, zoom and magnification user-controlled. [Message appearance](flower-message-appearance.md) owns transcript scale.

## Controls and layout density
Desktop uses 28px inline actions and 32px primary actions/fields. [Settings fields](runtime-settings.md#controls-and-stable-interaction) use `--floe-radius-field`. Button `size` owns height, padding, radius and type. Use `icon` for squares, `md` for text and `lg` for intended 36px targets. Avoid class overrides that silently replace primitive heights. Rows use 30px (32px terminal navigator). Coarse pointers require 44px rows/targets, 14px body and ≥16px fields. Focus changes border color only.

At 434px/758px fit mixed-script Markdown within 90% of frozen reference height. Match content and dimensions. Screenshots alone cannot establish CSS sizes.

# Boundaries

Scale governs appearance only. Flower retains draft, access, approval, focus and command-copy contracts. Workbench retains wheel, selection and floating coordinates.

# Evidence

- `redeven:internal/envapp/ui_src/src/ui/BodyTypography.browser.test.tsx` - Tests.
