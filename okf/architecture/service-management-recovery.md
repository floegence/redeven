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
Read-protected `GET /managed-web-services/{id}/inspection` shares uncached list facts. Preserve unrelated transactions and [resource ownership](#resource-ownership).

### Uninstall transaction
Use `runtime_manifest_json`, operation coordinator and event stream. Name reuse never transfers deletion consent.

Show blockers, identity and inspection errors per resource. Retain waives only that deletion. Pending review permits detachment but disables confirmation without loading copy or footer movement.

### Management archives and access
Registry v4 adds `active`, `detached` and `uninstalled`. Only active records require authorized Forwards and template uniqueness. Names, ports and reachability prove no ownership.

## Resource ownership
### Instance allocation
Bind Hosts to `instances/<service-id>/data`. Verify native identity and service/resource/generation labels at creation. Reject external Compose capabilities outside template policy.

### Observation and deletion
Match native container ID, managed name and service label. Expose only selected ID, state, ports and service IDs.

# Boundaries

`portforward_registry_v2` 3→4 preserves bindings, config, private-file references, history, paths and volume names atomically. Roll back failures. Reject unknown versions and drift without writes. Desktop/Runtime epoch 15 introduced management.

Retain data/workspace on uninstall by default. Never remove other containers. [Management recovery](#management-recovery) owns confirmation, journal resume, archives and preservation.

# Evidence

- `redeven:internal/managedwebservice/management_facts.go` - Source.
- `redeven:internal/managedwebservice/management_host_data_test.go` - Native Host uninstall, retained data, archive and entrance cleanup.
- `redeven:internal/envapp/ui_src/src/ui/pages/ManagedServiceManagementDrawer.browser.test.tsx` - Resource disclosure and stable review controls.
