---
type: UI Contract
title: Plugin discovery, placement and layout continuity
tags: [ui, plugins, activity, workbench, plugin-center]
lifecycle: contract
reviewed_at: "2026-11-16"
---
# Summary

Redeven owns plugin navigation, pins and geometry; published ReDevPlugin owns slots and authority. Retained documents preserve their own drafts while independent placements remain separate. Pinning changes shortcuts, not execution rights. Shared launcher interaction follows Plugin Center; exact owner, current policy and latest navigation determine placement.

# Contract

## Discovery and surfaces

### Discovery and pinning

[Center interaction](plugin-center-interaction.md#management-and-navigation) owns hover/click/keyboard/mobile entry, remembered destinations and retained overlays. Search intersects categories with NFKC/locale-folded names, canonical keywords and explicit locale aliases. Desktop/tablet details overlay without grid reflow. Tiles launch once without pin overlays; ContextMenu/right-click/Shift+F10 exposes info/current-mode pins and dismissal restores focus. Pinning retains Launcher. Center cards/details/context menus offer Activity pins with 44px targets; windows show identity/window controls only.

Ready connected administrators see Launcher Add and Creation history in both modes/mobile. Add routes creation, unfiltered market or package review; History goes directly to its list. Destination choice closes Launcher through creation's leave guard; menu dismissal retains search/Launcher/focus. Menus remain in owner floating band, 44px on mobile. Localized zero-delay top tooltips may flip; Add/open-close clears them and mobile auto-focused Close suppresses tooltip. Center consumes each entry request once, never replays review on refresh.

Environment-scoped Activity/Workbench pins synchronize accessibility but grant no launch/enable authority. Activity unpin awaits exact retirement; failure retains pin/error. Workbench unpin only removes shortcut. Other lifetimes stay independent.

### Recovery, installation and policy

Session-ready calls idempotent Host recoverEnabled, without timer. Use action_state; grants/source/policy/recovery cannot imply can_open. [Package review](plugin-package-review.md) owns install/recovery evidence. Unreadable inventory is not empty; failed mutations retain placement, reload authority and require fresh confirmation. Center joins inventory/grants/requirements/policy without renaming capabilities.

### Activity pages/windows

Center and creation open independent owner-bound windows in both modes; retain page search/selection/scroll or project route/composer/preview. Mode changes preserve documents; leaving hides owner windows until return. Mobile isolation releases before restoring available origin focus. Queued opens capture page/project owner, recheck exact identity and cannot reverse navigation/dismiss Settings/substitute another project. Repeated opens reuse only that owner's exact target. Pinned pages, ordinary windows and widgets keep separate slots/edits; never move iframes. Eviction closes only the exact creation window.

Without a page owner, Workbench opens exact canvas widget; Activity follows target's current pin from its first launch. Sidebar and Launcher share the pinned page path, never redirect to an older window. That ordinary window stays mounted/hidden while its pinned page is selected and reappears elsewhere. Unpinned targets open windows above current page without resetting remembered built-in page. Only latest pending navigation may select; queued opens cannot reverse later selection, leave-return or mode change. Pins cannot alter Center/creation/widget ownership.

Allocate slots only for visible placement/document; unopened hidden layouts need no iframe/authority/open/revoke. Once opening starts, hiding retains slot/drafts/selection/undo/work. The owned slot receives the latest context throughout opening and after reveal; identical context fingerprints send nothing. Windows use openSurfaceInSlot. Failure replaces iframe with local recovery; timeout offers Retry. Restart restores shortcuts/built-in page. Equal metadata preserves container; instance/surface/management revision/runtime generation retires lease. Cold opening has one themed accessible wait then ready/recovery. ReDevPlugin 3.29.0 separates bridge readiness from explicit application presentation. Opted-in packages require `surface.presentation.v1`; they restore data/drafts or render a stable error before `present()`. Upstream reveals only after parser completion, application commitment and acknowledgement of the latest delivered context revision. ReDevPlugin 3.31.1 also resolves pending styles and completes running finite CSS transitions/animations before initial readiness, including delayed pseudo-elements. The exact frame/context acknowledgement retires this one-time initialization behavior; later theme/interaction motion, infinite or paused CSS, and script-controlled animations remain unchanged. Existing immutable SDK and SDK-free packages benefit without rewriting. Application-owned work scheduled after `present()` is outside this commitment. No host timers, paint/DOM polling or post-reveal context replay. The existing 10-second deadline and cancellation remain authoritative; hidden documents need no animation frame to finish initialization.

Stable component functions and published Floe retained views preserve sibling/document identity through metadata/order. Assert inner document/draft as well as container; no reparenting or second keep-alive stack.

### Workbench and teardown

Overlays cannot forward input, guess focus or create bridges. One abort-aware FIFO confirmation starts on Cancel. Visible opening/ready placements may confirm initialization; hidden, terminally failed, retired or revoked owners cannot approve. Retired surfaces cannot download. Shell retains/uploads no export bytes.

## Layout continuity

Open captures mode/independent slots without creating Center widgets. workbench/actions/open_plugin atomically reuses/creates exact instance/surface. Late requests cannot lower revision/substitute surface. Failed cleanup retries reconciliation, never uninstall. Containers survive lease retirement. Committed/unknown platform effects invalidate registry first; no close after revoke. Shell owns disconnect, authenticated inventory restores layouts. Failed initial load leaves canvas unready/autosave off with Retry; saved cards require explicit reload/current authority.

## Pointer lock ownership

ReDevPlugin 3.28.1 owns acquisition observations/release; host permits pointer lock only in active Activity window or selected widget. Disable releases without reload; return never reacquires. Localized three-second hint explains Escape, whose first press releases without closing. Hide/blur/minimize/close/navigation/disposal retire lock. No added dialog or game detection.

# Boundaries

Manifest kinds remain view|command|background, not placement fields. Host never verifies packages/releases, mints tokens, serves assets, grants permissions or directly calls adapters. Retention grants no authority/store inspection/deleted-layout reconstruction/unsaved-memory recovery.

# Evidence

Shell/ActivityPluginSurfaceOpening/PluginPinButton fixtures cover real controls, latest-choice queueing, pin changes, separate owners, geometry, document retention and failure. November 16 native `check-plugin-first-presentation.mjs` passed 12 Weather/Mind Map 1.4.1 cases and four unchanged ops-console 1.2.0 cases on published ReDevPlugin 3.31.1. Coverage includes light/dark, module/restoration delay, latest theme, geometry from reveal, retained iframe/input across modes, fresh official-package close/reopen and verified owned cleanup. Ops-console controls had final computed colors and fully opaque content at `app_ready`, unchanged over 24 subsequent frames; the earlier package/runtime combination reproduced white controls and transparent content at that boundary. Browser fixtures also cover restored/error presentation without animation frames and cancellation. November 13 real Go-installed 3D plugin with independent child origin passed Chromium pointer-lock movement/Escape/visibility/identity/hint/disposal checks. This authenticated carrier is not full Flower or latency proof. Electron plugin lock remains blocked by macOS SecurityAgent secure input/WrongDocumentError; earlier HTML-preview evidence does not certify it. Navigation fixtures likewise do not prove model/plugin execution.
