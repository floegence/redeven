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

[Center interaction](plugin-center-interaction.md#management-and-navigation) owns entry, remembered destinations and overlays. Search intersects categories with NFKC/locale-folded names, canonical keywords and locale aliases. Tiles launch once; ContextMenu/right-click/Shift+F10 offers info/current-mode pins with focus restored on dismissal. Pinning retains Launcher. Center cards/details/menus offer Activity pins with 44px targets; windows show identity/window controls only.

Ready connected administrators see Add and Creation history in both modes/mobile. Add routes creation, unfiltered market or package review; History opens its list. Honor creation's leave guard; dismissal retains Launcher/search/focus. Keep menus in owner floating band with 44px mobile targets. Clear tooltips on Add/open/close and suppress mobile auto-focus tooltip. Consume entry requests once, without review replay on refresh.

Environment-scoped Activity/Workbench pins synchronize accessibility but grant no launch/enable authority. Activity unpin awaits exact retirement; failure retains pin/error. Workbench unpin only removes shortcut. Other lifetimes stay independent.

### Recovery, installation and policy

Session-ready calls idempotent Host recoverEnabled, without timer. Use action_state; grants/source/policy/recovery cannot imply can_open. [Package review](plugin-package-review.md) owns install/recovery evidence. Unreadable inventory is not empty; failed mutations retain placement, reload authority and require fresh confirmation. Center joins inventory/grants/requirements/policy without renaming capabilities.

### Activity pages/windows

Center/creation windows bind exact page/project owners, retaining page position and project drafts/preview across mode changes. Leaving hides them; release mobile isolation before restoring origin focus. Recheck queued identity without reversing navigation, closing Settings or substituting projects. Reuse only exact owner targets; eviction closes only that creation window. Pinned pages, windows and widgets keep separate slots/drafts; no iframe reparenting.

Without a page owner, Workbench opens exact canvas widget; Activity follows target's current pin from its first launch. Sidebar and Launcher share the pinned page path, never redirect to an older window. That ordinary window stays mounted/hidden while its pinned page is selected and reappears elsewhere. Unpinned targets open windows above current page without resetting remembered built-in page. Only latest pending navigation may select; queued opens cannot reverse later selection, leave-return or mode change. Pins cannot alter Center/creation/widget ownership.

Allocate slots on first visible placement only; hiding after open retains slot, drafts, selection and work. Send changed context through opening and reveal. Windows use `openSurfaceInSlot`; failure replaces iframe with local recovery, timeout offers Retry. Restart restores shortcuts/built-in page. Equal metadata preserves containers; instance/surface/management revision/runtime generation retires leases.

Cold open shows one themed accessible wait. ReDevPlugin owns reveal after parser completion, application commitment and latest-context acknowledgement. Opted-in `surface.presentation.v1` packages restore data/drafts or show stable error before `present()`; later app work is outside that promise. Since 3.31.1, initial readiness resolves pending styles and finite running CSS motion including pseudo-elements. Exact frame/context acknowledgement ends that initialization phase without altering subsequent, paused, infinite or script motion. Immutable SDK and SDK-free packages need no rewrite. Keep the upstream 10-second deadline/cancel; no host timers, DOM polling, animation-frame dependency or post-reveal replay.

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

Shell, ActivityPluginSurfaceOpening and PluginPinButton fixtures cover exact placement/queues/pins/retention. Nov 16 `check-plugin-first-presentation.mjs` on ReDevPlugin 3.31.1 passed delayed restoration, stable themed reveal and reopen/cleanup for Weather, Mind Map 1.4.1 and unchanged ops-console 1.2.0. Earlier builds reproduced white/transparent controls. Browser fixtures cover no-frame restored/error presentation and cancellation; counts are in Git (`282f5170020f`).

Nov 13 Go-installed 3D plugin passed Chromium pointer lock, movement, Escape, visibility and disposal in an independent origin. Electron remained blocked by macOS SecurityAgent/WrongDocumentError; HTML-preview evidence does not certify it. No model execution or latency claim. Git retains original runs.
