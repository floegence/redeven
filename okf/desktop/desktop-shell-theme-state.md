---
type: Desktop Contract
title: Desktop shell theme state
tags: [desktop, themes, ui, electron]
lifecycle: contract
reviewed_at: "2026-11-25"
---
# Summary

Shell appearance belongs to the viewing client. Desktop Welcome, local and remote Env Apps, detached previews and native chrome project one confirmed record from the running local Runtime. A browser uses its current authenticated Runtime and a site/profile-scoped client ID shared by its tabs. Only system mode follows the viewing device's OS. Resolve presets, file reading roles and portable documents through published Floe `/themes`; never copy palettes.

# Contract

Mode and preset choices submit one field against the observed revision. Runtime checks the published preset catalog or the mode of an installed document under the same lock as the write; only library mutations need full document validation. A first click can await the initial authenticated read, never rebuild from the presentation cache. Health polling refreshes metadata, not ownership; a replacement connection or private bridge credential invalidates the captured owner. A lost reply triggers a same-owner read, not another write. Move the check only on confirmation. On failure keep the choice retryable and announce the reason to assistive technology without adding visible text or moving the grid. Keep the normal pointer and keyboard focus; only slow saves show progress at the chosen control.

The authenticated namespace, endpoint and user own personal UI. The shell record adds the client ID and holds the source, both preset selections and complete library, including unused documents. Terminal and navigation retain their original Environment scope. GET requires read; PUT requires write and the observed section revision. Runtime validates using the published theme readers and atomically commits import, edit or deletion with its selection. Conflicts or lost confirmations do not replay a mutation. A cache is presentation data, not an installation receipt.

Desktop main uses the private local bridge (the registered default WSL host process on Windows), never the foreground SSH or Cloud connection. It does not start a stopped Runtime to fetch appearance. Typed actions from product windows target only this record. An unavailable owner leaves the last confirmed appearance visible; saves require a live owner. Focus and periodic reads reconcile windows after reconnect. Desktop Env Apps still use their session for terminal and navigation. A remote theme file can be read without giving the remote Runtime ownership of installation.

An unmodified client starts with the legacy Runtime shell record if present. Otherwise Desktop can seed an empty record from its legacy device settings, with revision zero. Neither step overwrites the original. When both contain custom themes, Runtime wins; to recover an old device-only document, extract its `document` from `renderer_storage["desktop:shell-theme-selection"]` (JSON string) in a copy of `desktop-ui-state.json`, then explicitly import the `.floe-theme.json` file. Never merge remote libraries automatically.

Floe CSS and Monaco share resolved roles. [Surface material](../ui/surface-material.md) stays separate. Theme popovers need one localized heading and accessible mode group, no subtitle/caption or resolved-system row. Inline settings keep the mode label. Porcelain Light pairs white content with warm off-white navigation; blue marks focus and the selected preset without recoloring the primary action. Text/placeholder/syntax contrast remains at least 4.5:1 and essential controls 3:1, preserving focus and editing continuity.

Portable v2 documents include mode, semantic colors/references, editor rules, shadows, terminal overrides and features. Export independent bytes with no installation/base identity; import new ID, edit same ID. Atomically validate/upgrade v1 without inheriting preset-ID effects; failure preserves originals. Built-ins seed text role references; custom colors remain independent. Explicit terminal theme overrides shell terminal role; system forced colors win.

Studio isolates draft, previews resolved roles and saves for its mode without switching system mode. One role declaration serves storage, studio and Flower. Reader/settings/chart roles can override semantic defaults independently. Preview Workbench, Flower, editor, terminal and [file reading colors](../ui/file-preview-viewport-and-rendering.md) in place. The file scene renders a localized Markdown sample; its background and text swatches open their respective fields. Narrow stacks, wide pairs, one footer. Native chrome uses the same shell foreground/background.

Design with Flower attaches source, schema, role guide and commands using default cwd, no directory picker. Cancel/failed admission preserves draft; success closes Settings and opens the returned thread. `theme import FILE --request ID` stages one validated scratch document; only requesting live client observes completion, validates matching bytes and installs once. CLI acceptance is not install confirmation. No Downloads, file presentation or preference-store write. Plain `theme import FILE` validates; opening a file does not install.

Typography remains outside portable themes. Welcome/Desktop Env share a key; browser Env uses its namespace. Empty family and 100% use defaults. Imports/exports/switches leave typography and terminal glyph/syntax preferences alone. Floe font combobox previews family, accepts custom names, applies on choice, clears with Default and discards search on Escape.

Only custom theme thumbnails have a remove button, at the upper right. The button is independent of the selection control: it confirms the clicked theme by name and removes only its ID, without applying it first. Removing a selected shell theme restores the published default for its mode without changing the source or the other mode; a selected terminal palette returns to the terminal default. Other selections and exported files are untouched.

# Boundaries

Resolve public npm dependencies without sibling wiring/patches. Desktop renderer storage cannot become canonical. Theme files are bounded data, not executable CSS. Hosts admit only supported role names, color recipes and features. Product styling remains subject to theme-source checks.

# Evidence

- `redeven:internal/envapp/ui_src/scripts/checkThemeColorSources.mjs` - Source.
- `redeven:internal/envapp/ui_src/src/styles/porcelainLightVisibility.browser.test.tsx` - Published CSS, visible control and Monaco bracket contrast; retained draft, selection, focus and scroll across theme switches.
