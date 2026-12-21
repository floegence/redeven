---
type: Desktop Contract
title: Desktop shell theme state
tags: [desktop, themes, ui, electron]
lifecycle: contract
reviewed_at: "2026-12-18"
---
# Summary

Appearance follows the viewer. Desktop windows and native chrome share one local Runtime record. Browser tabs share a site/profile client ID on the authenticated Runtime. System mode tracks the viewer's OS. Desktop and Env App share Floe ThemePicker's mode-filtered `/themes` catalog.

# Contract

Localize built-ins, retain imported names and apply features standalone. Both modes and copies use `high-contrast` edges, reading cues and stationary selection. Charts default to Floe roles. Welcome title bar matches the page with a themed drag divider.

Bundle portable Terracotta Light/Dark and independent dark terminal palette alongside published presets without changing defaults or libraries. Share IDs across pickers, CLI, validators, chrome and viewers. Generate viewer styles from locked Floe CSS and bundled presets with shared roles.

Scope source, mode choices and library by namespace, endpoint, user and client ID. GET needs read, PUT write and observed section revision. Under lock validate mode selections and complete library documents before atomic commit. Reread lost replies without replay. Show confirmed choice, preserve focus and offer accessible retry. Polls preserve owner, connection/credential changes invalidate it.

Main uses private local bridge (default registered WSL on Windows). Never start Runtime for themes. Keep confirmed appearance offline. Reconcile periodically and on focus. Remote reads grant no install. Navigation/terminal remain session-scoped.

Migrate legacy Runtime first or seed empty revision zero from device settings. Keep originals and remote libraries separate. Recover device-only themes by importing `document` from `renderer_storage["desktop:shell-theme-selection"]` in copied `desktop-ui-state.json` as `.floe-theme.json`.

Resolve Floe CSS, Monaco and chrome separately from [material](../ui/surface-material.md). Preserve focus, selection and editor state. Require text/syntax/placeholder contrast ≥4.5:1, essential controls ≥3:1. Respect forced colors and terminal overrides. Export independent v2 bytes without installation/base ID. Assign IDs on import, retain on edit. Upgrade v1 atomically without preset changes.

Studio isolates drafts including [reader colors](../ui/file-preview-viewport-and-rendering.md). Save preserves system mode. Share role schema across storage/Studio/Redi with separate reader/settings/chart overrides. Design with Redi sends source/schema/guide/commands from default cwd. Keep drafts on failure/cancel, open returned thread on success.

Plain import validates. `theme import FILE --request ID` stages validated scratch data. Only requesting live client verifies bytes and installs once. Exclude Downloads, file presentation and CLI preference writes.

# Boundaries

Keep typography (default family, 100%), glyphs and syntax client-local. Confirm removal by clicked name/ID without selecting. Restore affected mode/terminal default. Keep source and exports. Use unpatched public npm and noncanonical renderer storage. Bound roles/recipes/features, check sources and reject executable CSS.

# Evidence

- `redeven:desktop/scripts/check-welcome-toolbar.mjs` - Title bar colors.
- `redeven:internal/envapp/ui_src/scripts/themeCommand.node-test.mjs` - CLI.
- `redeven:internal/envapp/ui_src/src/styles/hostApplicationAppearance.browser.test.tsx` - Viewer presets.
- `redeven:internal/envapp/ui_src/scripts/checkThemeColorSources.mjs` - Colors.
- `redeven:internal/envapp/ui_src/src/styles/porcelainLightVisibility.browser.test.tsx` - Contrast and state retention.
