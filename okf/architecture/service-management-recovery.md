---
type: Runtime Contract
title: Service management recovery and resource ownership
tags: [architecture, web-services, recovery, ui, persistence]
lifecycle: contract
reviewed_at: "2026-11-09"
---
# Summary

Registry owns allocations, transactions and identity. Fresh backend facts govern recovery and deletion. Expose uncertain ownership and unavailable Start without substituting Retry or Restart. Only reviewed admin plans for verified resources can bypass failed Host maintenance hooks.

# Contract

## Management recovery
### Facts and actions
`ServiceFacts` reports presence, ownership, runtime state, inspection completeness, references and time.

### Review and execution
Read-protected `GET /managed-web-services/{id}/inspection` shares list facts without caching.

Preserve unrelated lifecycle transactions.

See [resource ownership](#resource-ownership) for instance and legacy boundaries.

### Uninstall transaction
Use `runtime_manifest_json`, operation coordinator and event stream.

Name reuse never transfers deletion consent.

Attribute blockers and specific inspection errors to each resource. Show identity and reason in the drawer. Retain removes only that deletion requirement. Pending review disables confirmation without loading copy or footer movement.

Allow detachment during unresolved review.

### Management archives and access
Registry v4 adds `active`, `detached` and `uninstalled`. Only active records require authorized Forwards and count for template uniqueness.

Names, ports and cached reachability prove no ownership.

## Resource ownership
### Instance allocation
Bind new Hosts to `instances/<service-id>/data`.

Verify native identity and service/resource/generation labels on creation.

Reject unsupported external Compose capabilities under template policy.

### Observation and deletion
Match container native ID, managed name and service label exactly.

Expose selected container ID, state, ports and service IDs only. Exclude arbitrary labels and secrets.

# Boundaries

`portforward_registry_v2` 3→4 atomically preserves bindings, configuration, private-file refs, operation history and locations. Roll back failures. Reject unknown versions and drift read-only. Desktop/Runtime epoch 15 covers management.

Keep volume names and directories intact during upgrade. Uninstall retains data/workspace by default. Never remove another container for cleanup. [Management recovery](#management-recovery) owns confirmation, journal resume, archive navigation and preservation.

# Evidence

- `redeven:internal/managedwebservice/management_facts.go` - Source.
- `redeven:internal/managedwebservice/management_host_data_test.go` - Native Host uninstall, retained data, archive and entrance cleanup.
- `redeven:internal/envapp/ui_src/src/ui/pages/ManagedServiceManagementDrawer.browser.test.tsx` - Resource disclosure and stable review controls.
