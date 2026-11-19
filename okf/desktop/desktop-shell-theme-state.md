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
- A v2 theme contains its mode, semantic colors, references, editor rules, shadows, terminal overrides and appearance features. Export captures an independent document without installation identity or a base preset dependency. Import assigns a new ID; edit keeps the ID. Existing v1 libraries are validated and upgraded together without adopting effects that depended on the old preset ID. A failed write must not replace the original records.
- The shared studio previews an isolated draft. Save remembers that mode's theme without changing system mode. Redeven declares product roles and features once for the studio, storage and Flower. Reader links, settings controls and chart roles can be overridden without changing unrelated semantic colors. Explicit terminal themes take priority over shell terminal overrides; forced system colors remain authoritative.
- The preview rail switches between Workbench, Flower, editor and terminal. Editing or comparing a valid draft updates the current scene in place. Selecting a chart series, link, code sample or terminal cursor opens its color field. Wide dialogs pair the preview with the controls; narrow dialogs stack them above the same save footer.
- Built-in themes seed matching surface text roles as references to the main foreground. Explicit colors in imported and saved documents remain independent. Preview and installation use the same resolved roles.
- Desktop main stores user documents and selections in one atomic preference write. Browser-only libraries use the existing environment storage namespace. Shell and terminal design requests use the default working directory without a directory control. Cancel or failed admission preserves the draft; successful admission closes settings and goes directly to the returned thread.
- Native chrome uses the resolved preview background and semantic foreground. Renderers receive validated source documents, never the main-only semantic projection. The same document resolves into Floe CSS and Monaco colors.
- Design with Flower attaches the source document, schema, role guide and commands. Its default prompt requests direct import. `theme import FILE --request ID` atomically stages one validated document in that thread's scratch directory; only the requesting live client observes the completed conversation, revalidates the matching document and installs it once. CLI submission is not installation confirmation. No Downloads copy, file presentation, repository access or direct preference-store write is needed. Ordinary `theme import FILE` remains a validation/readiness check; opening a theme file never installs it automatically.
- Appearance stores interface font family and text scale outside portable themes. Welcome and Desktop Env share one Desktop storage key; browser Env scopes the preference to its namespace. Empty family and 100% retain the design system defaults. Theme switching, export and import never read or write typography; terminal glyph settings and syntax emphasis retain their own contracts.
- The shared Floe font combobox previews family names and accepts custom names. Typing searches without applying; choosing a result applies it, Escape discards the query, and the default option clears the override.

# Boundaries

Resolve public npm dependencies without sibling wiring/patches. Desktop renderer storage cannot become canonical. Theme files are bounded data, not executable CSS. Hosts admit only supported role names, color recipes and features. Product styling remains subject to theme-source checks.

# Evidence

- `redeven:internal/envapp/ui_src/scripts/checkThemeColorSources.mjs` - Source.
- `redeven:internal/envapp/ui_src/src/styles/porcelainLightVisibility.browser.test.tsx` - Published CSS, visible control and Monaco bracket contrast; retained draft, selection, focus and scroll across theme switches.
