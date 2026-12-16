---
type: UI Contract
title: App Center interaction
tags: [ui, apps, app-center, workbench, accessibility]
lifecycle: contract
reviewed_at: "2026-12-16"
---
# Summary

Redeven retains App Center navigation, search, selection and drafts. Floe supplies surfaces, presence and input. Candidate builds preserve previews. Bind changes to exact instances through close review. Installation, configuration and recovery have separate owners.

# Contract

## Management and navigation

Show updates independently of enabled/disabled/attention states. Route reusable sources to review. For uploads, Continue editing requires a unique active owner draft matching exact instance. Otherwise select file. Never infer project by name, publisher or App ID.

Keep [failed checks](plugin-package-review.md#failed-checks) in review with Retry. Treat version and source status as unknown.

Load Center on demand. Retain workspace and Apps selection through Center, history and creation. Use one breadcrumb through loading/failure. Root returns to workspace. Link Center/history ancestors. Below 768px collapse middle entries into keyboard/touch dropdown.

Guard repeated departure and await close/persistence. Cancel preserves document, focus and composer. Commit one history entry. Restore focus to visible mode entry, content or ancestor heading. Mode switch resizes content, reselect returns to workspace. Retain canvas, windows, search and scroll. Lock/recovery disables pages. Settings/confirmation gate through exit.

On the Activity Bar, Apps keeps its accessible name and shows only the Floe-anchored launcher on hover. Other buttons and pinned apps keep their tooltips. Moving into the launcher preserves focus and the current page. Focus inside keeps it open. Outside or iframe input, blur or hide closes it. Click or Enter opens the remembered destination (default Center) once. ArrowDown opens the launcher. On touch, use Apps or More. Never reparent the iframe.

Center manages catalog/install/update/remove; exact configuration opens global Settings. Open creates/reuses an exact owner window in either mode. Neither reads, completion nor recovery dismiss Center. Creation keeps route, composer, thread and preview. Stale targets fail in place.

Reserve sort space. Retain cards without animation. Separate Discover adoption/version from Installed state. Use responsive filters, short localized categories and 44px coarse targets. Show managers Add in unfiltered Discover/Installed including empty, excluding loading/error. Route to creation, market or review and restore focus.

## Creation

[Plugin creation interaction](plugin-creation-interaction.md) owns drafts, history, preview, installation review and decoration. [visual comments](plugin-visual-comments.md) owns screenshot review and annotation. Share shell guard throughout.

## Recovery

Details discovers retained data read-only even when enabled; date/instance suffix identifies recovery. Disable and continue requests exact Host review with retention warning, never auto-enables or hides behind hashes. Bind owner/instance/current RW-admin authority. Refresh retains review; close aborts reads. Unknown recovery checks status; unknown disable rereads inventory without repeating writes. Committed recovery survives list failure. Native radios/Floe Dialog own isolation/focus/keyboard/mobile targets.

# Boundaries

Management grants no execution. Global placement covers Settings/confirmations, not ordinary widget menus.

# Evidence

`pnpm test:activity-plugin-layout` samples the built Activity edge while leaving all three plugin destinations. `EnvAppShell.flowerCompanion.browser.test.tsx`, `AppWorkspaceNavigation.browser.test.tsx` and `AppCenterWorkbench.browser.test.tsx` cover launcher hover, tooltips, guard/history/focus, locale and responsive geometry, and retained canvas windows/content.

November 9–14 Floe/ReDevPlugin browser/native qualification restored exact previews and history. `check_plugin_creation_model.mjs` created, commented, revised, installed and restarted a timer. Draft deletion retained installation. Cleanup preserved source profile. IndexedDB/recovery fixtures cover lost receipts and authority. Navigation alone proves neither model nor build streaming. Git retains runs.
