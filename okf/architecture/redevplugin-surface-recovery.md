---
type: Architecture Contract
title: Plugin surface recovery and permissions
tags: [architecture, plugins, ui, recovery]
lifecycle: contract
reviewed_at: "2026-12-13"
---
# Summary

Env App shares one authenticated plugin client, scope and install observer. Close and reconnect retain request identity and outcome. Retry checks current inventory before reopening only the failed surface. Healthy siblings stay mounted. Refresh never replays business requests.

# Contract

## Inventory and revisions
One placement coordinator. Mutations bind management/policy/revoke revisions. For committed/unknown, Host revokes before SDK scope teardown and refresh. Never close twice or blindly retry. Confirm exact permissionIDs.

Retry retires the failed slot and reopens only the revalidated owner/component. Revision/generation changes replace keyed leases. Enable refreshes before writing and restores already-enabled surfaces directly. Read failures preserve healthy leases but block reopen.

Author previews check development Host availability before slot allocation without install grants. Only a ready visible preview losing gateway lease may retire its slot, revalidate inventory and reopen the same artifact/generation once. Installed surfaces and other terminal failures require manual recovery. Settings preserves healthy frames.

Activity, Workbench and Center refresh in place, preserving layout, effects, siblings and mounted DOM. Detaching reloads consumed tickets. Report retirement/navigation delivery failures once per slot without closing siblings or reaching the Workbench error boundary.

## Installation and execution
Match startup observations to enabled instance, fingerprint, install time, management revision and session. Failure/recovery hides Center, panel, pin and Workbench launches, preserving surfaces and data. Restore only Host `action_state` targets. Update, reinstall, disable or uninstall retires observations. Localize reason and explicit per-install retry. Center reports session read failure once. Host rechecks open.

App handles Worker budget, memory and deadline failures. Keep Surface and drafts without replay. Host recovery covers terminal Surface errors only.

## Close
On narrow uninstall, restore heading focus after modal exit. request-close asks once about unsaved changes in the user's language. Cancel retains the slot. Forced invalidation skips consent. Never close again after success. SDK can blank content and revoke origin/bridge while retaining layout. Reopen requires a fresh authorized slot.

# Boundaries

Observers present/localize released facts, never infer retryability, recreate requests, close slots or start workers. [Platform integration](plugin-platform-integration.md) owns placement/geometry.

# Evidence

- `redeven:internal/envapp/ui_src/src/ui/apps/AppPreviewAccess.browser.test.tsx:1` - Blocked-preview recovery and stale-read fencing.
- `redeven:internal/redevpluginintegration/author_flower_test.go:508` - Flower preview without installation grants, followed by formal install review.
- `redeven:internal/redevpluginintegration/integration.go:240` - Source.
- `redeven:scripts/check_redevplugin_dependency_boundary.sh:1` - Tests.
