---
type: Runtime Contract
title: Managed Web Services
tags: [architecture, web-services, runtime, containers, security]
lifecycle: contract
reviewed_at: "2026-11-24"
---
# Summary

Redeven owns instances, resources, bindings, operations and forwards. Load published redeven-service-templates before Registry/Manager. Default installs to recommendations unless compatibly overridden. Failed creation removes only verified new containers, keeping workspace and data.

# Contract

RuntimeBinding v2/SHA-256 binds Host paths, container name or Compose project/root. Separate [opening](managed-web-service-opening.md) from health. Base ServiceView [recovery](service-management-recovery.md#management-recovery) on current facts.

Retain Registry v1 lineage, Forward paths since v2, source metadata, personal bases, digest bindings and originals by v8, adoption evidence in v9. Keep config, release/binding, workspace/resources, desired/observed state, protected Forward and failures. No executable copies or redeploy. See [open-session](web-service-browser-sessions.md#browser-sessions).

## Install admission

Empty `workspace_path` selects instance storage. Preview `install-plans` with `workspace_only` before creation, inputs or consent. Renew within one plan lifetime of expiry with same caller/template, empty path and prior `plan_digest`. Create needs reviewed absolute path and live plan digest. Consume review cache on admission, keep receipt.

Preflight/Create verify template, inputs, notices, family, workspace and plan. Commit service, forward and operation together. Return 202 without locked registry/Docker probes. Run `release_validation` before `environment_check` and execution in background. Lifecycle-gated uncached `GET managed-web-services/install-requests/{request_id}` returns receipt or null even on early failure/cancel.

## Host release application
Install and verify. Share final metadata digest across launch, journal and Registry after trust enrichment. Replace process and check health before commit. Restore stopped intent or retain recovery on failure.

## Image pull feedback
Report command and ordered redacted output through success, cancel or failure (400 lines/128 KiB). Estimate rate from recent downloads. Keep sparse samples and decay on observed inactivity. Track layer completion separately.

# Boundaries

No built-in identities, copy, assets, commands or app-specific adoption. Never auto-upgrade, infer ownership from engines, move app data or exceed typed template credential policy.

# Evidence

- `redeven:internal/managedwebservice/host_update_identity_test.go` - Stale digest, running/stopped intent.
- `redeven:internal/managedwebservice/host_update_native_test.go` - Real replacement and Open without live npm.
- `redeven:internal/managedwebservice/image_pull_docker_integration_test.go` - `REDEVEN_IMAGE_PULL_DOCKER_TEST=1` needs cached `docker:29-dind` and Desktop host networking. Isolated daemon/throttled registry verify two unique layers, bytes/rate, command/output, pinned cache and misses. Remove owned daemon/volumes only. Optional UI export via `REDEVEN_IMAGE_PULL_EVIDENCE`.
- `redeven:internal/managedwebservice/install_admission_test.go` - Identity, replay and family exclusion.
