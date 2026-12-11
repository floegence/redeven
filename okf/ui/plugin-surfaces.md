---
type: UI Contract
title: App discovery, placement and layout continuity
tags: [ui, plugins, activity, workbench, plugin-center]
lifecycle: contract
reviewed_at: "2026-11-16"
---
# Summary

Redeven owns App navigation, pins and geometry; published ReDevPlugin owns slots and authority. Retained documents preserve their own drafts while independent placements remain separate. Pinning changes shortcuts, not execution rights. Shared launcher interaction follows App Center; exact owner, current policy and latest navigation determine placement.

# Contract

## Discovery and surfaces

### Discovery and pinning

[Center interaction](plugin-center-interaction.md#management-and-navigation) owns entry/overlays. Search intersects categories with NFKC/locale-folded names, keywords and aliases. Activate tiles once; right-click/Shift+F10 exposes info and current-mode pinning with focus return. Ready connected admins get Add and creation history; respect departure guard, consume entry request once. Environment-scoped pins synchronize shortcuts, not rights. Activity unpin waits for exact retirement; failure retains pin. Workbench unpin removes shortcut only.

### Recovery, installation and policy

Session-ready calls idempotent Host recoverEnabled, without timer. Use action_state; grants/source/policy/recovery cannot imply can_open. [Package review](plugin-package-review.md) owns install/recovery evidence. Unreadable inventory is not empty; failed mutations retain placement, reload authority and require fresh confirmation. Center joins inventory/grants/requirements/policy without renaming capabilities.

### Activity pages/windows

Center/Studio windows bind page/project owners. Hide on departure without destroying drafts/preview; restore mobile focus after releasing isolation. Reuse exact target only; eviction closes only that creation window. Pins, windows and widgets have independent slots/documents. Never reverse later navigation, close Settings or substitute projects.

Without a page owner, Workbench opens exact canvas widget. Activity follows *current* pin, even on first launch: sidebar and launcher use the pinned page, not a prior window. Keep that ordinary window hidden while pinned page is selected. An unpinned target opens over the current page. Only latest pending intent can select; mode change or leave/return retires queued navigation.

Allocate on first visible placement. Hiding retains slot, draft, selection and work; send changed context through open/reveal. `openSurfaceInSlot` failures show local recovery, timeout offers Retry. Equal metadata retains inner document, not just container. Instance/surface/management revision/runtime generation retires leases.

ReDevPlugin owns first reveal after parse, app commitment and latest-context ACK. `surface.presentation.v1` restores drafts or presents stable error before `present()`. Since 3.31.1 initial readiness resolves pending styles and finite running CSS motion including pseudo-elements; do not interrupt subsequent, paused, infinite or scripted motion. Keep upstream 10s deadline/cancel; no local timer, DOM polling, rAF dependency, iframe reparenting or post-reveal replay.

### Workbench and teardown

Overlays cannot forward input, guess focus or create bridges. One abort-aware FIFO confirmation starts on Cancel. Visible opening/ready placements may confirm initialization; hidden, terminally failed, retired or revoked owners cannot approve. Retired surfaces cannot download. Shell retains/uploads no export bytes.

## Layout continuity

`workbench/actions/open_app` creates or reuses the exact instance and surface, without creating Center widgets. `redeven.app` state binds `kind: app`, `app_id`, `app_instance_id` and `surface_id`. Late requests cannot lower revision or substitute a surface. `remove_app` removes only that instance's placement, not its installation. Containers survive lease retirement. Committed/unknown platform effects invalidate registry first; no close after revoke. Shell owns disconnect, authenticated inventory restores layouts. Failed initial load leaves canvas unready/autosave off with Retry; saved cards require explicit reload/current authority.

## Pointer lock ownership

ReDevPlugin 3.28.1 owns acquisition observations/release; host permits pointer lock only in active Activity window or selected widget. Disable releases without reload; return never reacquires. Localized three-second hint explains Escape, whose first press releases without closing. Hide/blur/minimize/close/navigation/disposal retire lock. No added dialog or game detection.

# Boundaries

Manifest kinds remain view|command|background, not placement fields. Host never verifies packages/releases, mints tokens, serves assets, grants permissions or directly calls adapters. Retention grants no authority/store inspection/deleted-layout reconstruction/unsaved-memory recovery.

# Evidence

Shell, ActivityAppSurfaceOpening and AppPinButton fixtures cover exact placement/queues/pins/retention. Nov 16 `check-plugin-first-presentation.mjs` on ReDevPlugin 3.31.1 passed delayed restoration, stable themed reveal and reopen/cleanup for Weather, Mind Map 1.4.1 and unchanged ops-console 1.2.0. Earlier builds reproduced white/transparent controls. Browser fixtures cover no-frame restored/error presentation and cancellation; counts are in Git (`282f5170020f`).

Nov 13 Go-installed 3D plugin passed Chromium pointer lock, movement, Escape, visibility and disposal in an independent origin. Electron remained blocked by macOS SecurityAgent/WrongDocumentError; HTML-preview evidence does not certify it. No model execution or latency claim. Git retains original runs.
