---
type: Desktop Contract
title: Desktop shell theme state
tags: [desktop, themes, ui, electron]
lifecycle: contract
reviewed_at: "2026-12-18"
---
# Summary

Shell appearance belongs to the viewing client. Desktop windows and native chrome share one local Runtime record. Browser tabs share a site/profile client ID on their authenticated Runtime. System mode follows the viewer's OS. Published Floe `/themes` resolves shared presets and portable documents.

# Contract

Desktop and Env App use Floe ThemePicker with the same mode-filtered catalog. Localize built-in names and preserve imported names. Apply colors and features even standalone. Key field edges, reading cues and stationary selection to `high-contrast` across both modes and copies. Default charts to Floe roles. Welcome title bar shares page background with themed drag divider.

Redeven bundles Terracotta Light and Dark as portable Floe documents alongside the published presets. Terminal settings offer an independent dark Terracotta palette alongside Floeterm presets. Built-ins require no installation and leave initial defaults and personal libraries intact. The CLI, preference validators, native chrome and standalone viewers use the same preset IDs as their pickers. Generate viewer styles from the locked Floe CSS and the bundled presets, retaining the roles used by both viewers and their shared styles.

Key source, both mode selections and library by namespace, endpoint, user and client ID. GET needs read. PUT needs write and observed section revision. Under lock validate changed selections against the installed or built-in mode and library edits as full documents. Commit atomically. On lost reply reread same owner without replay. Display confirmed choice, retaining focus and accessible retry. Polls preserve owner. Replacing connection/credentials invalidates it.

Desktop main uses private local bridge (default registered WSL on Windows). Never start Runtime for themes. Keep confirmed appearance offline, reconcile windows periodically and on focus. Remote file reads grant no install. Terminal/navigation stay session-scoped.

Migrate legacy Runtime first, else seed empty revision zero from device settings. Preserve originals without merging remote libraries. Recover device-only themes by importing `document` from `renderer_storage["desktop:shell-theme-selection"]` in copied `desktop-ui-state.json` as `.floe-theme.json`.

Resolve Floe CSS, Monaco and native chrome separately from [material](../ui/surface-material.md). Preserve selection, focus and editor state. Require text/syntax/placeholder contrast ≥4.5:1 and essential controls ≥3:1. Export independent v2 bytes without installation/base ID. Assign IDs on import, retain on edit. Upgrade v1 atomically without preset effects. Respect forced colors and explicit terminal overrides.

Studio isolates drafts including [reader colors](../ui/file-preview-viewport-and-rendering.md). Saving preserves system mode. Share one role schema across storage, Studio and Redi with independent reader/settings/chart overrides. Design with Redi sends source/schema/guide/commands from default cwd. Keep drafts on cancel or failed admission. Open returned thread on success.

`theme import FILE --request ID` stages validated scratch data. Only requesting live client verifies bytes and installs once. CLI acceptance covers staging only. Plain import validates only. Exclude Downloads, file presentation and CLI preference writes.

Keep typography (default family, 100%), glyphs and syntax client-local across switches/import. Confirm removal by clicked custom name/ID without selecting. Restore selected mode's published default or terminal default. Preserve other selections, source and exports.

# Boundaries

Use public npm without sibling wiring/patches. Renderer storage stays noncanonical. Admit bounded theme data with supported roles, recipes and features. Exclude executable CSS and enforce source checks.

# Evidence

- `redeven:desktop/scripts/check-welcome-toolbar.mjs` - Compares the rendered title bar and page backgrounds across published presets.
- `redeven:internal/envapp/ui_src/scripts/themeCommand.node-test.mjs` - Verifies preset discovery, export and validation.
- `redeven:internal/envapp/ui_src/src/styles/hostApplicationAppearance.browser.test.tsx` - Compares standalone viewer rendering with every built-in preset.
- `redeven:internal/envapp/ui_src/scripts/checkThemeColorSources.mjs` - Checks the sources of UI colors.
- `redeven:internal/envapp/ui_src/src/styles/porcelainLightVisibility.browser.test.tsx` - Published CSS, visible control and Monaco bracket contrast, retained draft, selection, focus and scroll across theme switches.
