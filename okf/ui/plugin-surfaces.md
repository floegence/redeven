---
type: UI Contract
title: App discovery, placement and layout continuity
tags: [ui, plugins, activity, workbench, plugin-center]
lifecycle: contract
reviewed_at: "2026-11-16"
---
# Summary

Redeven owns App navigation, pins and geometry. ReDevPlugin owns slots and authority. Each placement retains independent documents and drafts. App Center owns launcher behavior. Place by exact owner, current policy and latest intent. Pins grant no execution.

# Contract

## Discovery and surfaces

### Discovery and pinning

[Center](plugin-center-interaction.md#management-and-navigation) owns entry/overlays. Intersect categories with NFKC/locale-folded names, keywords and aliases. Activate tiles once. Right-click/Shift+F10 shows info and mode pinning, restoring focus. Ready connected admins get Add/history. Guard departure and consume requests once. Sync shortcuts per Environment. Activity unpin requires successful retirement. Workbench removes shortcut only.

### Recovery, installation and policy

On session ready call idempotent Host recoverEnabled without timer. Require action_state for can_open. [Review](plugin-package-review.md) owns install/recovery evidence. Distinguish unreadable from empty. Failed mutations retain placement, reload authority and need fresh confirmation. Center joins inventory/grants/requirements/policy with original capability names.

### Activity pages/windows

Bind Center/Studio windows to page/project. Hide on departure, retaining drafts/preview. Restore mobile focus after isolation. Reuse exact targets. Evict only affected creation window. Separate pin/window/widget slots and documents. Never reverse navigation, close Settings or substitute projects.

Without page owner Workbench opens exact widget. Activity sidebar and launcher follow current pin even on first launch, hiding prior window while pinned page selected. Unpinned targets open over current page. Only latest intent selects. Mode change or leave/return retires queue.

Allocate on first visible placement. Hide retains slot, draft, selection and work. Send context changes via open/reveal. Recover `openSurfaceInSlot` locally, offering Retry on timeout. Equal metadata preserves inner document. Instance/surface/management revision/runtime generation changes retire leases.

ReDevPlugin reveals after parse, app commitment and latest-context ACK. `surface.presentation.v1` restores drafts or stable error before `present()`. Since 3.31.1 await initial styles and finite running CSS motion including pseudo-elements. Leave later, paused, infinite and scripted motion intact. Keep upstream 10s deadline/cancel. No local timer, polling, rAF dependency, iframe reparenting or replay.

### Workbench and teardown

Overlays never forward input, guess focus or bridge. Start abort-aware FIFO confirmation on Cancel. Only visible opening/ready owners may confirm initialization. Block failed, retired and revoked owners. Retired surfaces cannot download. Shell never retains/uploads exports.

## Layout continuity

`workbench/actions/open_app` creates/reuses exact instance/surface without Center widgets. `redeven.app` binds `kind: app`, `app_id`, `app_instance_id`, `surface_id`. Late requests cannot lower revision or substitute surfaces. `remove_app` removes placement alone. Retain containers on lease retirement. For committed or uncertain effects invalidate the registry first. Never close after revoke. Shell owns disconnect. Restore from authenticated inventory. On initial failure keep canvas unready, disable autosave and offer Retry. Saved cards require explicit reload/current authority.

## Pointer lock ownership

ReDevPlugin 3.28.1 observes acquisition and releases lock. Permit only active Activity window or selected widget. Disable releases without reload. Never reacquire on return. Localize three-second Escape hint. First Escape releases without closing. Release on hide/blur/minimize/close/navigation/disposal. No dialog or game detection.

# Boundaries

Manifest kinds view|command|background convey no placement. Host never verifies packages/releases, mints tokens, serves assets, grants permissions or calls adapters directly. Retention allows no authority, store inspection, deleted-layout reconstruction or unsaved-memory recovery.

# Evidence

Shell, ActivityAppSurfaceOpening and AppPinButton test placement/queues/pins/retention. Nov 16 `check-plugin-first-presentation.mjs` on 3.31.1 verified delayed restoration, themed reveal, reopen and cleanup for Weather, Mind Map 1.4.1 and ops-console 1.2.0 after earlier white/transparent controls. Browser fixtures verify no-frame restore/errors and cancellation (`282f5170020f`).

Nov 13 independent-origin Go-installed 3D plugin passed Chromium lock, movement, Escape, visibility and disposal. macOS SecurityAgent/WrongDocumentError blocked Electron. HTML preview cannot certify it. No model or latency claim.
