---
type: UI Contract
title: App Center interaction
tags: [ui, apps, app-center, workbench, accessibility]
lifecycle: contract
reviewed_at: "2026-12-13"
---
# Summary

Redeven owns retained App Center navigation, search, selection and authoring; Floe owns shared surfaces, presence and input. Discovery/navigation grant no execution. Candidate builds preserve previews/drafts, and application changes use explicit immutable identity and close review. Installation, configuration and recovery retain separate owners.

# Contract

## Management and navigation

Show available updates independently of enabled, disabled and attention states. A single action model routes reusable sources to review, uploaded Apps with a unique active owner draft matching the exact installed instance to Continue editing, and other uploads to file selection. Never infer the project from a name, publisher label or App ID.

Keep [failed checks](plugin-package-review.md#failed-checks) in review with an explicit retry. A failed check establishes neither that the App is current nor that its source must change.

App Center loads on demand. Center, history and authoring keep Apps selected without replacing the underlying workspace. One breadcrumb spans loading, failure and content. Root returns to workspace; linked ancestors open Center/history. Collapse middle ancestors below 768px into a keyboard/touch dropdown. No duplicate return row.

Every authoring departure awaits close/persistence. Guard repeat activation; cancellation retains document, focus and composer. Commit one history entry. Return focus to the visible current-mode entry/content host or ancestor heading. Mode switch resizes the same content; reselect returns to workspace. Keep canvas, windows, search and scroll mounted. Lock/recovery makes pages inert. Global Settings/confirmation gate input through exit.

Floe anchors the Apps launcher. Hover corridor neither navigates nor takes focus; nested focus retains it, outside/iframe input, blur or hide closes. Click/Enter opens remembered destination (default Center) once; Down opens keyboard launcher. On touch, use the Apps tab or More. Never reparent the iframe.

Center manages catalog/install/update/remove; exact configuration opens global Settings. Open creates/reuses an exact owner window in either mode. Neither reads, completion nor recovery dismiss Center. Creation keeps route, composer, thread and preview. Stale targets fail in place.

Keep toolbar sorting space stable across tabs and filters. Retain cards by identity without stagger/fade; distinguish Discover adoption/version from Installed state. Use responsive search/filter and 44px coarse targets. Use a short localized category label so the selected category fits on narrow screens. Managers see Add in unfiltered Discover/Installed including empty, not loading/error; choices route to creation, marketplace or source review with focus return.

## Creation

[Plugin creation interaction](plugin-creation-interaction.md) owns durable drafts/history, authoring, preview/install review and decoration; [visual comments](plugin-visual-comments.md) owns screenshot review and annotations. All creation destinations use the shared shell navigation and departure guard above.

## Recovery

Details discovers retained data read-only even when enabled; date/instance suffix identifies recovery. Disable and continue requests exact Host review with retention warning, never auto-enables or hides behind hashes. Bind owner/instance/current RW-admin authority. Refresh retains review; close aborts reads. Unknown recovery checks status; unknown disable rereads inventory without repeating writes. Committed recovery survives list failure. Native radios/Floe Dialog own isolation/focus/keyboard/mobile targets.

# Boundaries

Management grants no execution. Global placement covers Settings/confirmations, not ordinary widget menus.

# Evidence

`pnpm test:activity-plugin-layout` samples the built Activity edge while leaving all three plugin destinations. `EnvAppShell.flowerCompanion.browser.test.tsx`, `AppWorkspaceNavigation.browser.test.tsx` and `AppCenterWorkbench.browser.test.tsx` cover guard/history/focus, locale and responsive geometry, and retained canvas windows/content.

November 9–14 published Floe/ReDevPlugin qualification covered browser/native navigation, history and exact preview restoration. `check_plugin_creation_model.mjs` generated, revised with native comments, installed and restarted a timer; deleting its draft kept the installation. Owned processes/credentials were cleaned and source profile unchanged. IndexedDB/recovery fixtures cover lost receipts and exact authority. Navigation fixtures prove neither model execution nor build-phase streaming. Git retains full run records.
