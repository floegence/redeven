---
type: UI Contract
title: Plugin discovery, placement and layout continuity
tags: [ui, plugins, activity, workbench, plugin-center]
lifecycle: contract
reviewed_at: "2026-11-14"
---
# Summary

Redeven owns navigation/pins/geometry; published ReDevPlugin owns slots/authority. Tiles launch once without pin overlays. ContextMenu/right-click/Shift+F10 exposes info and current-mode pins; pinning keeps Launcher open and dismissal restores focus.

# Contract

## Discovery and surfaces
### Discovery and pinning
Activity Bar Plugins previews the Shell-root Launcher on hover and returns to the remembered plugin page on click; see [entry interaction](plugin-center-interaction.md#management). Search intersects categories with NFKC/locale-folded names, canonical keywords and explicit locale aliases. Desktop/tablet details overlay without grid reflow. Center cards/details/pinned context menus offer Activity pins with44px touch controls; floating windows show identity/window controls only.

Launcher headers expose Add plugin and Creation history to connected, ready administrators in Activity, Workbench and mobile. Add shares the Center's three actions: create a plugin, browse the unfiltered marketplace, or open source-package review. History opens the creation list directly. Choosing a destination closes Launcher and respects creation's navigation guard; dismissing the menu retains Launcher/search and restores trigger focus. Menus stay in the owning floating band, with44px mobile controls. Icon actions use localized, zero-delay top tooltips on hover/focus; viewport edges may flip them. Opening Add or closing Launcher clears tooltips. The mobile close control suppresses its automatic-focus tooltip. Center consumes each explicit entry request once, so refresh/reopening cannot replay source review.

Environment-scoped independent Activity/Workbench pin preferences synchronize selection/accessibility, granting no launch/enable/authority. Activity unpin must finish exact retirement first; failure keeps pin/error. Other surfaces keep lifetimes.

### Recovery, installation and policy
Session-ready invokes idempotent Host recoverEnabled, no timer. Placements consume action_state; grants/source/policy/recovery cannot infer can_open. [Installation](plugin-package-review.md#installation-progress) owns durable observation and [review](plugin-package-review.md#package-review) external packages. Failure retains placement. Center joins inventory/grants/requirements/policy; effects cannot rename capabilities. Failed mutation reloads authority and needs fresh confirmation.

### Activity pages/windows
Center opens/focuses an independent window above its retained page in Activity and Workbench, preserving search/filter/selection/scroll. Closing restores origin focus after mobile isolation releases, only while that origin is available. Existing pinned pages, ordinary Activity windows and Workbench widgets keep separate slots/edits; never move their iframes. Center windows survive mode changes with the same document; explicit navigation away hides them until Center returns. Queued opens capture their page owner without reversing later navigation or dismissing Settings. Startup/mode restoration only prepares underlying workspaces and cannot dismiss Center. Creation opens independent project-owned windows in either mode, retaining route/composer/preview when hidden; mobile isolates until close. Queued creation rechecks project; eviction closes exact window only.

Launcher captures the current Center or creation owner before joining the placement queue. Installed-preview actions capture their creation owner. Repeated opens reuse only that owner's exact target window; ordinary placements remain independent. A changed project rejects the queued open without navigating back or substituting the new project. Without an owning page, Workbench opens its exact canvas widget and Activity uses its ordinary window or pinned page.

Ordinary Activity launcher placement follows the exact target's current Activity pin, including its first launch. Sidebar and launcher opens share the pinned page path, retain its document and never redirect to an older floating window. An older ordinary window for that exact target stays mounted but hidden while its pinned page is selected; navigating elsewhere exposes the retained window again. Unpinned targets open ordinary windows above the current page, without resetting to a remembered built-in page. Only the latest pending plugin navigation may select its page; queued opens cannot reverse a later Activity selection, a leave-and-return sequence or a mode change. Center/creation owners and Workbench widgets remain independent of Activity pins.

Allocate fresh slot only for visible placement/document; hidden unopened layouts need no iframe/authority/open/revoke. After opening starts, hiding retains independent slot/draft/selection/undo/work. Concurrent visible opens capture current context revision and deliver later changes once. Windows use openSurfaceInSlot. Bridge/open failure replaces iframe with local recovery; timeout offers Retry. Restart restores shortcuts, opens built-in page.

Equal metadata preserves container/iframe; lifecycle owns visibility. Instance/surface/management revision/runtime generation changes retire lease. Cold opening has one themed accessible wait then ready/recovery, no cycling labels. Published3.23.2 waits for replacement parser/module graph/initial SDK context before reveal; host adds no timers/paint requirements/DOM inspection.

Stable pinned component functions own wrappers; metadata/order cannot remount siblings. Published Floe retained views own isolation/order; moving an iframe can reload it. Assert inner document/draft plus container, no second keep-alive stack.

### Workbench and teardown
[Continuity](#layout-continuity) owns bindings/removal/recovery. Overlays cannot forward input/guess focus/create bridges. Workbench unpin removes shortcut only. One abort-aware FIFO confirmation starts on Cancel; hidden/retired/revoked surfaces cannot approve, retired surfaces cannot download. Shell never uploads/retains export bytes.

## Layout continuity
Open captures mode/independent slots; neither creates Center widget. workbench/actions/open_plugin atomically reuses/creates exact instance/surface. Late requests cannot lower revision/substitute surface; failed cleanup retries reconciliation, never uninstall. Containers retain identity as leases retire. Committed/unknown platform effects invalidate registry first; no close after revoke. Shell owns disconnect; authenticated inventory restores layout. Failed initial load leaves canvas unready/autosave off with Retry; saved cards require explicit reload/fresh authority.

## Pointer lock ownership
Published ReDevPlugin3.28.1 owns pointer-lock acquisition observations and lifecycle release inside the isolated application. Redeven passes visible state and independently enables pointer lock only for the active Activity window or selected Workbench widget. Disablement releases the mouse without reloading the slot. Returning does not reacquire it. A localized three-second overlay explains Escape; the first Escape releases lock without closing the surface. Hidden, blur, minimize, close, navigation and disposal retire lock. This adds no permission dialog or game-specific detection.

# Boundaries

Manifest kinds stay view|command|background with semantic roles, not placement fields. Host never verifies packages/releases, mints tokens, serves assets, grants permissions or calls adapters directly. Retention grants no authority, store inspection, deleted-layout reconstruction or unsaved-memory recovery.

# Evidence

November14 shell browser acceptance uses published ActivityAppsMain and registry contributions to verify cold/repeated pinned launcher opens, switching between pinned pages, retained iframe/input identity and opening/closing an unpinned window above the selected page. Unit integration covers pinning after window creation and queued last-choice, navigation-away and roundtrip behavior. These fixtures qualify placement and document retention without real plugin execution.

November13 private 3D acceptance uses the production PluginSurfaceBody, published ReDevPlugin3.28.1, real Go package installation and independent child origin. Chromium passes acquisition, relative camera movement, Escape, inactive/unselected/hidden release, retained identity, fresh-gesture restoration, hint geometry/expiry and ordered disposal. The carrier supplies local session authentication; it is not a full Flower session or latency benchmark. Electron plugin acceptance remains externally blocked: the native window cannot acquire focus while the macOS SecurityAgent owns secure input, and native lock requests return WrongDocumentError. Earlier Electron WebContentsView HTML-preview/native lifecycle evidence does not certify the new plugin carrier.

smoke_desktop_plugin_first_presentation.mjs qualifies real isolated dark/light cold opens, delayed modules, retained input/reopening/titlebar. ActivityPluginSurfaceOpening.browser.test.tsx checks visible geometry/zero padding; PluginPinButton.test.ts blocks duplicate clicks and preserves authoritative state/Retry on failure.

EnvAppShell.flowerCompanion.browser.test.tsx clicks real Center card/detail controls in desktop Activity, Workbench and mobile, checking retained page/search/scroll/selection, iframe document identity through mode changes, isolation, close focus and explicit Back. EnvAppShell.localAccess.e2e.test.tsx covers repeated/failed/queued opens, separate placement owners, Settings, pinned-page/startup restoration and later navigation. These isolated fixtures qualify host navigation, not production plugin execution.
