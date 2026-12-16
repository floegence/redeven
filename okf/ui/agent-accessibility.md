---
type: Interaction Contract
title: Product accessibility for AI agents
tags: [ui, accessibility, computer-use, workbench]
lifecycle: contract
reviewed_at: "2026-11-02"
---
# Summary

Redeven owns accessible names/state/relationships while preserving layout, handlers, focus and inert exclusion. Scope claims accurately: accessibility edits alone certify neither WCAG nor model performance. Select uses combobox/listbox/option semantics; Dropdown remains an action menu.

# Contract

## Product semantics and unchanged interaction
Localize explicit Flower composer names for ordinary and private input. Preserve status, controls, menus, live announcements and inactive/collapsed boundaries. Roles must match actual keyboard behavior.

## Shared business-control localization
Env App, Desktop and Code App pin coordinated Floe releases. Keep Desktop core build-only and declare Pele/KaTeX peers in both renderers for diagrams. Env App I18nProvider supplies Floe LocaleProvider from the atomically active dictionary. DesktopWelcomeShell uses DesktopFloeLocaleProvider with launcher language and Desktop catalogs. Each locale defines all floeControls keys and placeholders matching upstream, using neutral count labels plus numbers. Switch mounted controls with the same locale owner. Preserve document language/direction and domain adapters.

Use upstream form identity, validation links, popup keys, submission/reset and civil dates. TerminalLayoutPicker binds the published Popover trigger to its real button for panel identity. Import generic Calendar and Breadcrumb from /ui, preserving legacy umbrella exports.

# Boundaries

## Shared gap decision and audit evidence
Published floe-webapp 0.86.25 exposed TabPanel `labelledBy` but no corresponding tab DOM identity or controlled-panel target on Tabs items.

Filtered tests qualify only executed cases.

# Evidence

- `redeven:internal/envapp/ui_src/src/ui/widgets/FileBrowserWorkspace.tsx` - Source.
- `redeven:internal/envapp/ui_src/src/ui/i18n/floeControls.test.ts` - Tests.
