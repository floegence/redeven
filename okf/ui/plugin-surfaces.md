---
type: UI Contract
title: Plugin discovery, placement and layout continuity
tags: [ui, plugins, activity, workbench, plugin-center]
lifecycle: contract
reviewed_at: "2026-11-10"
---
# Summary

Redeven owns navigation/pins/geometry; published ReDevPlugin owns slots/authority. Tiles launch once without pin overlays. ContextMenu/right-click/Shift+F10 exposes info and current-mode pins; pinning keeps Launcher open and dismissal restores focus.

# Contract

## Discovery and surfaces
### Discovery and pinning
Activity Bar Plugins opens Shell-root Launcher without navigation. Search intersects categories with NFKC/locale-folded names, canonical keywords and explicit locale aliases. Desktop/tablet details overlay without grid reflow. Center cards/details/pinned context menus offer Activity pins with44px touch controls; floating windows show identity/window controls only.

Launcher headers expose Add plugin and Creation history to connected, ready administrators in Activity, Workbench and mobile. Add shares the Center's three actions: create a plugin, browse the unfiltered marketplace, or open source-package review. History opens the creation list directly. Choosing a destination closes Launcher and respects creation's navigation guard; dismissing the menu retains Launcher/search and restores trigger focus. Menus stay in the owning floating band, with44px mobile controls. Icon actions use localized, zero-delay top tooltips on hover/focus; viewport edges may flip them. Opening Add or closing Launcher clears tooltips. The mobile close control suppresses its automatic-focus tooltip. Center consumes each explicit entry request once, so refresh/reopening cannot replay source review.

Environment-scoped independent Activity/Workbench pin preferences synchronize selection/accessibility, granting no launch/enable/authority. Activity unpin must finish exact retirement first; failure keeps pin/error. Other surfaces keep lifetimes.

### Recovery, installation and policy
Session-ready invokes idempotent Host recoverEnabled, no timer. Placements consume action_state; grants/source/policy/recovery cannot infer can_open. [Installation](plugin-package-review.md#installation-progress) owns durable observation and [review](plugin-package-review.md#package-review) external packages. Failure retains placement. Center joins inventory/grants/requirements/policy; effects cannot rename capabilities. Failed mutation reloads authority and needs fresh confirmation.

### Activity pages/windows
Center opens/focuses an independent window above its retained page in Activity and Workbench, preserving search/filter/selection/scroll. Closing restores origin focus after mobile isolation releases, only while that origin is available. Existing pinned pages, ordinary Activity windows and Workbench widgets keep separate slots/edits; never move their iframes. Center windows survive mode changes with the same document; explicit navigation away hides them until Center returns. Queued opens capture their page owner without reversing later navigation or dismissing Settings. Startup/mode restoration only prepares underlying workspaces and cannot dismiss Center. Creation opens independent project-owned windows in either mode, retaining route/composer/preview when hidden; mobile isolates until close. Queued creation rechecks project; eviction closes exact window only.

Launcher captures the current Center or creation owner before joining the placement queue. Installed-preview actions capture their creation owner. Repeated opens reuse only that owner's exact target window; ordinary placements remain independent. A changed project rejects the queued open without navigating back or substituting the new project. Without an owning page, Workbench opens its exact canvas widget and Activity uses its ordinary window or pinned page.

Allocate fresh slot only for visible placement/document; hidden unopened layouts need no iframe/authority/open/revoke. After opening starts, hiding retains independent slot/draft/selection/undo/work. Concurrent visible opens capture current context revision and deliver later changes once. Windows use openSurfaceInSlot. Bridge/open failure replaces iframe with local recovery; timeout offers Retry. Restart restores shortcuts, opens built-in page.

Equal metadata preserves container/iframe; lifecycle owns visibility. Instance/surface/management revision/runtime generation changes retire lease. Cold opening has one themed accessible wait then ready/recovery, no cycling labels. Published3.23.2 waits for replacement parser/module graph/initial SDK context before reveal; host adds no timers/paint requirements/DOM inspection.

Stable pinned component functions own wrappers; metadata/order cannot remount siblings. Published Floe retained views own isolation/order; moving an iframe can reload it. Assert inner document/draft plus container, no second keep-alive stack.

### Workbench and teardown
[Continuity](#layout-continuity) owns bindings/removal/recovery. Overlays cannot forward input/guess focus/create bridges. Workbench unpin removes shortcut only. One abort-aware FIFO confirmation starts on Cancel; hidden/retired/revoked surfaces cannot approve, retired surfaces cannot download. Shell never uploads/retains export bytes.

## Layout continuity
Open captures mode/independent slots; neither creates Center widget. workbench/actions/open_plugin atomically reuses/creates exact instance/surface. Late requests cannot lower revision/substitute surface; failed cleanup retries reconciliation, never uninstall. Containers retain identity as leases retire. Committed/unknown platform effects invalidate registry first; no close after revoke. Shell owns disconnect; authenticated inventory restores layout. Failed initial load leaves canvas unready/autosave off with Retry; saved cards require explicit reload/fresh authority.

# Boundaries

Manifest kinds stay view|command|background with semantic roles, not placement fields. Host never verifies packages/releases, mints tokens, serves assets, grants permissions or calls adapters directly. Retention grants no authority, store inspection, deleted-layout reconstruction or unsaved-memory recovery.

# Evidence

smoke_desktop_plugin_first_presentation.mjs qualifies real isolated dark/light cold opens, delayed modules, retained input/reopening/titlebar. ActivityPluginSurfaceOpening.browser.test.tsx checks visible geometry/zero padding; PluginPinButton.test.ts blocks duplicate clicks and preserves authoritative state/Retry on failure.

EnvAppShell.flowerCompanion.browser.test.tsx clicks real Center card/detail controls in desktop Activity, Workbench and mobile, checking retained page/search/scroll/selection, iframe document identity through mode changes, isolation, close focus and explicit Back. EnvAppShell.localAccess.e2e.test.tsx covers repeated/failed/queued opens, separate placement owners, Settings, pinned-page/startup restoration and later navigation. These isolated fixtures qualify host navigation, not production plugin execution.
