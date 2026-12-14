---
type: Architecture Contract
title: Plugin surface recovery and permissions
tags: [architecture, plugins, ui, recovery]
lifecycle: contract
reviewed_at: "2026-12-13"
---
# Summary

Env App owns one authenticated plugin client, shared scope and installation observer. Panel closure or reconnect retains exact request identity and outcome. Refreshing a surface never repeats a business operation. Retry checks the current inventory before reopening the failed surface and leaves healthy sibling frames mounted.

# Contract

## Inventory and revisions
One authenticated adapter/client/scope/placement coordinator. Mutations carry current management/policy/revoke revision. Committed/unknown uses Host revoke then SDK scope teardown/refresh,no second close/blind retry. Confirmation names exact permissionIDs.

User Retry retires failed slot,awaits authoritative inventory and reopens only current original owner/component. Changed revisions/generations replace keyed lease;retired owners cannot duplicate. Enable refreshes first and writes only if still disabled;already-enabled restores without mutation. Failed reads preserve healthy leases,never authorize failed-slot reopening.

Author previews use the development Host's canonical startup availability before allocating a slot. They never prompt for installation grants. A ready, visible preview whose gateway lease becomes invalid may retire the failed slot and reopen the same artifact and generation once after inventory revalidation. Other terminal errors keep the normal recovery action. Installed surfaces never reopen automatically. Existing healthy frames survive settings navigation.

Activity/Workbench/Center share refresh preserving layout/effects/siblings and mounted DOM;iframe detach reloads consumed tickets. Retirement/navigation delivery faults use exact-slot first-error path,never Workbench boundary/sibling close.

## Installation and execution
Startup observations bind instance, fingerprint, installation time and management revision. Only matching enabled inventory receives the result. A failed or recovering instance loses launch targets in Center, panel, pins and Workbench, not its declared surfaces or data. Successful recovery never adds a target outside Host `action_state`. Update, reinstall, disable or uninstall invalidates old observations without another recovery pass. Localize the reason and action; only an explicit retry action retries that installation. Fence late replies by installation and session. A failed whole-session read is reported once in Center. The Host rechecks admission on open.

Worker budget/memory/deadline errors belong to app,revoke no Surface,drafts or replay. Host recovery handles terminal Surface errors only.

## Close
Narrow uninstall restores focus after modal exit to surviving heading. request-close gives one localized unsaved confirmation,preserves slot on cancel;forced invalidation bypasses consent. Successful close suppresses duplicate disposal close. SDK may retain layout while blanking document/removing origin/bridge authority;geometry is no authority,fresh authorized slot required to reopen.

# Boundaries

Observers present/localize released facts, never infer retryability, recreate requests, close slots or start workers. [Platform integration](plugin-platform-integration.md) owns placement/geometry.

# Evidence

- `redeven:internal/envapp/ui_src/src/ui/apps/AppPreviewAccess.browser.test.tsx:1` - Blocked-preview recovery and stale-read fencing.
- `redeven:internal/redevpluginintegration/author_flower_test.go:508` - Flower preview without installation grants, followed by formal install review.
- `redeven:internal/redevpluginintegration/integration.go:240` - Source.
- `redeven:scripts/check_redevplugin_dependency_boundary.sh:1` - Tests.
