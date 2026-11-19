---
type: Desktop Contract
title: Desktop shell theme state
tags: [desktop, themes, ui, electron]
lifecycle: contract
reviewed_at: "2026-11-18"
---
# Summary

One validated Desktop theme snapshot drives Welcome, Env App, chrome and generated documents. Admit built-in presets and portable theme documents through Floe `/themes`; never copy palettes. Explicit choices survive OS changes, which affect the result only in system mode.

# Contract

Preload supplies initial snapshot; asynchronous IPC writes never block input. Desktop main atomically saves theme library/selections; browser-only uses environment namespace. Settings/chrome/documents resolve active Floe tokens; renderers get validated documents, not main-only projection. Floe CSS and Monaco share resolved roles. [Surface material](../ui/surface-material.md) stays separate. Theme popovers need one localized heading and accessible mode group, no subtitle/caption or resolved-system row. Inline settings keep the mode label. Porcelain Light preserves text/placeholder/syntax contrast of at least 4.5:1 and essential controls 3:1, including focus and editing continuity.

Portable v2 documents include mode, semantic colors/references, editor rules, shadows, terminal overrides and features. Export independent bytes with no installation/base identity; import new ID, edit same ID. Atomically validate/upgrade v1 without inheriting preset-ID effects; failure preserves originals. Built-ins seed text role references; custom colors remain independent. Explicit terminal theme overrides shell terminal role; system forced colors win.

Studio isolates draft, previews resolved roles and saves for its mode without switching system mode. One role declaration serves storage, studio and Flower. Reader/settings/chart roles can override semantic defaults independently. Preview Workbench/Flower/editor/terminal in place; clicking an element opens its field. Narrow stacks, wide pairs, one footer. Native chrome uses the same preview foreground/background.

Design with Flower attaches source, schema, role guide and commands using default cwd, no directory picker. Cancel/failed admission preserves draft; success closes Settings and opens the returned thread. `theme import FILE --request ID` stages one validated scratch document; only requesting live client observes completion, validates matching bytes and installs once. CLI acceptance is not install confirmation. No Downloads, file presentation or preference-store write. Plain `theme import FILE` validates; opening a file does not install.

Typography remains outside portable themes. Welcome/Desktop Env share a key; browser Env uses its namespace. Empty family and 100% use defaults. Imports/exports/switches leave typography and terminal glyph/syntax preferences alone. Floe font combobox previews family, accepts custom names, applies on choice, clears with Default and discards search on Escape.

Only custom theme thumbnails have a remove button, at the upper right. The button is independent of the selection control: it confirms the clicked theme by name and removes only its ID, without applying it first. Removing a selected shell theme restores the published default for its mode without changing the source or the other mode; a selected terminal palette returns to the terminal default. Other selections and exported files are untouched.

# Boundaries

Resolve public npm dependencies without sibling wiring/patches. Desktop renderer storage cannot become canonical. Theme files are bounded data, not executable CSS. Hosts admit only supported role names, color recipes and features. Product styling remains subject to theme-source checks.

# Evidence

- `redeven:internal/envapp/ui_src/scripts/checkThemeColorSources.mjs` - Source.
- `redeven:internal/envapp/ui_src/src/styles/porcelainLightVisibility.browser.test.tsx` - Published CSS, visible control and Monaco bracket contrast; retained draft, selection, focus and scroll across theme switches.
