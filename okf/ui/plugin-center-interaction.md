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

Show updates independently of enabled/disabled/attention state. Review reusable sources. Offer Continue editing for uploads only with one active owner draft for the exact instance. Otherwise select file. Never infer project from name, publisher or App ID.

Retain [failed checks](plugin-package-review.md#failed-checks) with Retry. Version/source remain unknown.

Lazy-load Center. Preserve workspace and Apps selection through history/creation. Keep one breadcrumb across loading/failure. Root returns to workspace. Link Center/history ancestors. Below 768px collapse middle links into keyboard/touch menu.

Serialize departure through close/save. Cancel retains document, focus and composer. Commit one history entry. Refocus visible mode entry, content or ancestor heading. Mode switch resizes, reselect returns to workspace. Retain canvas, windows, search and scroll. Lock/recovery disables pages. Guard Settings/confirmation through exit.

Keep Activity Bar Apps accessible name. Hover shows only Floe-anchored launcher. Other buttons/pins keep tooltips. Entering preserves page/focus. Focus within holds open. Outside/iframe input, blur or hide closes. Click/Enter opens remembered destination once (default Center). ArrowDown opens launcher. Use Apps or More on touch. Never reparent iframe.

Center manages catalog/install/update/remove. Configure exact instance in global Settings. Open reuses or creates exact owner window in either mode. Retain Center through reads, completion and recovery. Preserve creation route, composer, thread and preview. Fail stale targets in place.

Reserve sort space. Keep cards static. Separate Discover adoption/version from Installed state. Use responsive filters, short localized categories and 44px coarse targets. Show managers Add in unfiltered Discover/Installed including empty but excluding loading/error. Route to creation, market or review. Restore focus.

## Creation

[Creation](plugin-creation-interaction.md) owns drafts, history, preview, installation review and decoration. [Visual comments](plugin-visual-comments.md) owns screenshot review/annotation. Share shell guard.

## Recovery

Details reads retained data even when enabled. Identify recovery by date/instance suffix. Disable and continue requests exact Host review with retention warning, without auto-enable or hash-only identity. Bind owner, instance and current RW-admin. Refresh retains review. Close aborts reads. Resolve uncertainty by status for recovery, inventory for disable. Never replay writes. Committed recovery survives list failure. Native radios/Floe Dialog own isolation, focus, keyboard and mobile targets.

# Boundaries

Management grants no execution. Global placement covers Settings/confirmations, not ordinary widget menus.

# Evidence

`pnpm test:activity-plugin-layout` samples built Activity edge leaving all three destinations. `EnvAppShell.flowerCompanion.browser.test.tsx`, `AppWorkspaceNavigation.browser.test.tsx` and `AppCenterWorkbench.browser.test.tsx` check hover, tooltips, guard, history, focus, locales, geometry and canvas retention.

Nov 9–14 Floe/ReDevPlugin browser/native checks restored previews/history. `check_plugin_creation_model.mjs` created, commented, revised, installed and restarted a timer. Deleting draft retained installation. Cleanup preserved source profile. IndexedDB/recovery fixtures cover lost receipts and authority. Navigation cannot prove model/build streaming.
