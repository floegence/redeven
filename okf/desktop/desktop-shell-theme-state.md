---
type: Desktop Contract
title: Desktop shell theme state
tags: [desktop, themes, ui, electron]
lifecycle: contract
reviewed_at: "2026-11-18"
---
# Summary

One validated Desktop theme snapshot drives Welcome, Env App, chrome and generated documents. Admit built-in presets and portable theme documents through Floe `/themes`; never copy palettes. OS changes apply only in system mode.

# Contract

- Preload supplies the initial snapshot; user writes use asynchronous IPC without blocking input. [Surface material](../ui/surface-material.md) remains independent.
- Settings derive content, panels, insets, dividers, controls and selections from active tokens, including Classic presets.
- Welcome and Env App theme popovers begin with one localized, single-line Theme heading. Omit the selected-preset subtitle and visible color-mode caption; keep the color-mode radiogroup accessibly named. Inline settings retain their visible mode label. Both presentations omit the resolved-system-mode hint so switching the source does not add or remove a row above the themes.
- Porcelain Light uses published neutral porcelain surfaces and charcoal controls. Product CSS must preserve readable secondary text and placeholders (at least 4.5:1), essential control indicators (at least 3:1), stable focus geometry and native editing state across theme switches. Monaco syntax, colored bracket pairs and text-preserving highlights share the same reading threshold.
- A portable theme inherits one published light or dark base. The Floe picker previews changes in a draft; successful save remembers that mode's theme without changing the source. Import assigns a fresh ID, edit retains the ID, and export contains no installation identity. Invalid inputs and failed Desktop writes leave acknowledged state intact.
- Desktop main stores user documents and selections in one atomic preference write. Browser-only libraries use the existing environment storage namespace. Welcome and Env App consume the same Floe studio; Env App also hands Flower the starting document and bounded format contract as an editable turn. Generation returns an artifact for explicit import, not authority to change appearance.
- Native chrome uses the resolved preview background and semantic foreground. Renderers receive validated source documents, never the main-only semantic projection. The same document resolves into Floe CSS and Monaco colors.

# Boundaries

Resolve public npm dependencies without sibling wiring/patches. Desktop renderer storage cannot become canonical. A theme file is data, never executable CSS; only published role names and validated literal color values may override its base. Product styling remains subject to theme-source checks.

# Evidence

- `redeven:internal/envapp/ui_src/scripts/checkThemeColorSources.mjs` - Source.
- `redeven:internal/envapp/ui_src/src/styles/porcelainLightVisibility.browser.test.tsx` - Published CSS, visible control and Monaco bracket contrast; retained draft, selection, focus and scroll across theme switches.
