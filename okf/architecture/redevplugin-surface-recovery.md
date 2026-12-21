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
One coordinator binds mutations to management/policy/revoke revisions and exact permissionIDs. On commit or uncertainty Host revokes before SDK teardown and refresh. Never double-close or blindly retry.

Retry replaces failed slots only after owner/component validation. Revision/generation changes replace keyed leases. Refresh before enable. Restore enabled surfaces directly. Failed reads preserve healthy leases but block reopen.

Check development Host before preview allocation without install grants. Only ready visible previews losing gateway leases may automatically retire, revalidate and reopen the same artifact/generation once. Installed surfaces and other terminal failures require manual recovery.

Settings, Activity, Workbench and Center refresh in place preserving layout, effects and frames. Detachment reloads consumed tickets. Report retirement/navigation failures once per slot without affecting siblings or Workbench.

## Installation and execution
Match startup state by enabled instance, fingerprint, install time, management revision and session. During failure/recovery hide Center, panel, pin and Workbench launches but retain surfaces and data. Restore Host `action_state` targets only. Clear observations on update/reinstall/disable/uninstall. Localize reasons and per-install retry. Report Center session read failures once. Host rechecks open.

Apps handle Worker budget, memory and deadline failures without losing drafts or replaying. Host recovers terminal Surface errors only.

## Close
Refocus heading after narrow uninstall. Localized request-close confirms unsaved changes once. Cancel retains slot. Forced invalidation skips consent. SDK may blank content and revoke origin/bridge in place. Reopen requires fresh authorization and slot.

# Boundaries

Observers only present localized facts. Never infer retries, recreate requests, close slots or start Workers. [Platform integration](plugin-platform-integration.md) owns placement/geometry.

# Evidence

- `redeven:internal/envapp/ui_src/src/ui/apps/AppPreviewAccess.browser.test.tsx:1` - Blocked-preview recovery and stale-read fencing.
- `redeven:internal/redevpluginintegration/author_flower_test.go:508` - Redi preview without installation grants, followed by formal install review.
- `redeven:internal/redevpluginintegration/integration.go:240` - Source.
- `redeven:scripts/check_redevplugin_dependency_boundary.sh:1` - Tests.
