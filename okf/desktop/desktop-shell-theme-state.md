---
type: Desktop Contract
title: Desktop shell theme state
tags: [desktop, themes, ui, electron]
lifecycle: contract
reviewed_at: "2026-12-14"
---
# Summary

Shell appearance belongs to the viewing client. Desktop windows and native chrome share one local Runtime record; browser tabs share a site/profile client ID on their authenticated Runtime. System mode follows the viewer's OS. Published Floe `/themes` owns palettes and portable documents.

# Contract

Desktop and Env App use Floe's mode-filtered catalog and ThemePicker, localize published names, and keep user-defined names verbatim. Apply the preset's feature list with its colors, including in standalone viewers. Both high-contrast modes and installed copies use `high-contrast`, not a preset ID, for field edges, reading cues and stationary selection. Chart series use Floe chart roles unless explicitly customized.

The Welcome title bar and environment page share the active theme's page background. The theme's divider marks the draggable area.

Scope the record by namespace, endpoint, user and client ID. Store source, both mode selections and the complete library. GET requires read; PUT requires write and observed section revision. Validate changed selection against the installed/published mode under the write lock; validate full documents on library mutations. Commit selection and library atomically. On lost reply read the same owner, never repeat a mutation. Show confirmed choice only; failures retain focus and retry with accessible feedback. Health polling does not change owner; connection/credential replacement invalidates it.

Desktop main uses its private local bridge (registered default WSL host on Windows), never the foreground remote connection. Don't start a stopped Runtime to fetch theme. Keep last confirmed appearance while unavailable; reconcile live windows on focus/periodic reads. Reading a remote file grants no installation authority. Terminal and navigation remain session-scoped.

Migrate first from legacy Runtime, otherwise seed an empty Desktop record at revision zero from device settings. Preserve originals; never merge remote libraries. Recover device-only themes explicitly from `renderer_storage["desktop:shell-theme-selection"]` in a copy of `desktop-ui-state.json`: import the `document` as `.floe-theme.json`.

Floe CSS, Monaco and native chrome use resolved roles; [material](../ui/surface-material.md) is separate. Preserve selection, focus and editor state. Text/syntax/placeholder contrast ≥4.5:1, essential controls ≥3:1. Portable v2 exports independent bytes without installation/base ID. Import creates a new ID; edit retains it. Upgrade v1 atomically without preset-ID effects. System forced colors win; explicit terminal theme overrides shell terminal roles.

Studio previews an isolated draft, including [file reading colors](../ui/file-preview-viewport-and-rendering.md); saving a mode does not switch system mode. One role schema serves storage, Studio and Flower, with independent reader/settings/chart overrides. Design with Flower sends source/schema/role guide/commands from default cwd. Cancel or failed admission keeps draft; success opens returned thread. `theme import FILE --request ID` stages a validated scratch document; only the requesting live client verifies matching bytes and installs once. CLI acceptance is not installation. Plain import validates only. No Downloads, file presentation or CLI preference write.

Typography is client-local, outside portable themes (default family, 100%); switching/import leaves glyph and syntax preferences alone. Only custom themes can be removed. Confirm clicked name/ID without selecting first. Removing a selected preset restores its mode's published default (terminal: terminal default), preserving other selections, source and exports.

# Boundaries

Resolve public npm dependencies without sibling wiring/patches. Desktop renderer storage cannot become canonical. Theme files are bounded data, not executable CSS. Hosts admit only supported role names, color recipes and features. Product styling remains subject to theme-source checks.

# Evidence

- `redeven:desktop/scripts/check-welcome-toolbar.mjs` compares the rendered title bar and page backgrounds across published presets.
- `redeven:internal/envapp/ui_src/scripts/checkThemeColorSources.mjs` - Source.
- `redeven:internal/envapp/ui_src/src/styles/porcelainLightVisibility.browser.test.tsx` - Published CSS, visible control and Monaco bracket contrast; retained draft, selection, focus and scroll across theme switches.
