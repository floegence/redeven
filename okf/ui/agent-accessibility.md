---
type: Interaction Contract
title: Product accessibility for AI agents
tags: [ui, accessibility, computer-use, workbench]
lifecycle: contract
reviewed_at: "2026-11-02"
---
# Summary

Redeven supplies accessible names, state and relationships. Keep layout, handlers, focus and inert boundaries intact. Accessibility edits alone certify neither WCAG nor model performance. Select uses combobox/listbox/option semantics. Dropdown remains an action menu.

# Contract

## Product semantics and unchanged interaction
Localize ordinary/private Redi composer names. Preserve controls, menus, announcements and collapsed boundaries. Match roles to keyboard behavior.

## Shared business-control localization
Coordinate Floe pins across Env App, Desktop and Code App. Desktop core is build-only. Both renderers declare Pele/KaTeX diagram peers. Env App I18nProvider feeds Floe LocaleProvider the atomically active dictionary. DesktopWelcomeShell uses DesktopFloeLocaleProvider with launcher language and Desktop catalogs. Match upstream floeControls keys and placeholders per locale. Pair neutral count labels with numbers. Switch mounted controls with their locale owner, preserving document language, direction and domain adapters.

Use upstream form identity, validation, popup keys, submit/reset and civil dates. Bind TerminalLayoutPicker’s Popover trigger to its real button. Import Calendar and Breadcrumb from /ui. Keep legacy umbrella exports.

# Boundaries

## Shared gap decision and audit evidence
Floe Webapp 0.86.25 exposed TabPanel `labelledBy` but lacked matching DOM tab IDs and panel targets.

Filtered tests cover executed cases only.

# Evidence

- `redeven:internal/envapp/ui_src/src/ui/widgets/FileBrowserWorkspace.tsx`
- `redeven:internal/envapp/ui_src/src/ui/i18n/floeControls.test.ts`
