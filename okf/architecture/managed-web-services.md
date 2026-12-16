---
type: Runtime Contract
title: Managed Web Services
tags: [architecture, web-services, runtime, containers, security]
lifecycle: contract
reviewed_at: "2026-11-24"
---
# Summary

Redeven owns instances, resources, bindings, operations and forwards. Load published redeven-service-templates before Registry/Manager. Default new installs to recommendations unless explicitly overridden compatibly. Failed creation removes only verified new containers, preserving workspace and data.

# Contract

RuntimeBinding v2/SHA-256 binds Host paths, container name or Compose project/root. Separate [opening](managed-web-service-opening.md) from health. ServiceView offers actions by current facts despite old errors. Use [explicit recovery](service-management-recovery.md#management-recovery).

Retain Registry v1 lineage, ordinary Forward paths since v2, source metadata, personal bases, instance digest bindings and originals by v8, first-adoption evidence in v9. Preserve configuration, release/binding, workspace/resources, desired/observed state, protected Forward and failures. No executable copies or second deployment. See [open-session](web-service-browser-sessions.md#browser-sessions).

## Install admission

Empty `workspace_path` selects instance storage. Preview without creation via `install-plans` and `workspace_only` before inputs/consent. Renew within one plan lifetime after expiry with same caller/template, empty path and prior `plan_digest`. Create requires reviewed absolute path and live full-plan digest. Consume review cache on admission and retain receipt.

Preflight/Create verify local template, inputs, notices, family, workspace and plan. Commit service, forward and operation together. Return 202 without locked registry/Docker probes. Background `release_validation` checks saved selection before `environment_check` and execution. Query even early failures/cancellation via lifecycle-authorized uncached `GET managed-web-services/install-requests/{request_id}` for receipt or null.

## Host release application
Install and verify. Share final metadata digest across launch, journal and Registry to avoid false pending changes after trust enrichment. Replace process and check health before commit. Restore stopped intent or retain recovery on failure.

## Image pull feedback
Report executed command and ordered redacted output through success, cancellation or failure (400 lines/128 KiB). Estimate rate from recent downloaded bytes. Retain sparse samples and decay on observed inactivity. Track layer completion independently.

# Boundaries

No built-in service identities, copy, assets, commands or application-specific adoption logic live here. Never auto-upgrade releases, infer ownership from engine state, move application data or exceed typed template credential policy.

# Evidence

- `redeven:internal/managedwebservice/host_update_identity_test.go` - Stale digest and running/stopped intent.
- `redeven:internal/managedwebservice/host_update_native_test.go` - Real replacement, health, identity, Open and cleanup with deterministic install, no live npm.
- `redeven:internal/managedwebservice/image_pull_docker_integration_test.go` - `REDEVEN_IMAGE_PULL_DOCKER_TEST=1` requires cached `docker:29-dind` and Desktop host networking. Isolated daemon and throttled registry test two unique layers, bytes/rate, retained command/output, pinned cache and missing images. Remove only owned daemon/volumes. Optional `REDEVEN_IMAGE_PULL_EVIDENCE` exports active UI evidence.

- `redeven:internal/managedwebservice/install_admission_test.go` - Blocked Registry/Docker admission, changed identity, idempotent receipt and family exclusion.
