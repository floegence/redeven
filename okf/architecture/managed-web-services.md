---
type: Runtime Contract
title: Managed Web Services
tags: [architecture, web-services, runtime, containers, security]
lifecycle: contract
reviewed_at: "2026-11-24"
---
# Summary

Redeven owns instances/resources/bindings/operations/forwards; verified templates define behavior. Load published redeven-service-templates before Registry/Manager. Recommendations default new installs; explicit compatible releases override and later catalogs never change installed identity. Failed creation removes only verified new containers, preserving data/workspace for review.

# Contract

RuntimeBinding v2/SHA-256 binds Host paths, container name or Compose project/root. [Opening](managed-web-service-opening.md) distinguishes entrance from health. ServiceView owns available actions; old errors cannot disable healthy instances. See [explicit recovery](service-management-recovery.md#management-recovery).

Registry retains v1 lineage: ordinary-forward paths since schema 2; source metadata, personal bases, instance digest bindings and original directories by schema 8; schema 9 adds first-adoption evidence. Keep configuration, release/binding, workspace/resources, desired/observed state, protected Forward and failures. No copied executable spec or second deployment. [Session policy](web-service-browser-sessions.md#browser-sessions) owns open-session.

## Install admission

Empty `workspace_path` requests an instance-owned directory. `install-plans` with `workspace_only` previews it before inputs/consent, creating nothing. Renew for the same caller/template with empty path and previous `plan_digest` for one plan lifetime after expiry; the path alone confers no rights. Create needs reviewed absolute path and unexpired full-plan digest. Consume cached reviews on admission, not durable receipt.

Preflight/Create check local template, inputs, notices, family, workspace and plan. Persist service/forward/operation atomically; return 202 without registry/Docker probes under request lock. Background `release_validation` verifies persisted selection before `environment_check` and runtime work. Failure/cancel remains queryable before workspace creation. Uncached lifecycle-authorized `GET managed-web-services/install-requests/{request_id}` returns receipt or null, without execution.

## Host release application
Update installs/verifies, resolves final installed metadata into one digest, replaces the process and health-checks before commit. Launch/journal/registry share the final digest; enriched trust creates no false pending changes. Originally stopped services return to stopped after verification. Failure retains rollback/recovery.

## Image pull feedback
Container pulls publish the executed command and ordered output through the existing operation reporter, including success, failure and cancellation. The reporter owns redaction and the 400-line/128-KiB output bound. Transfer rate derives from observed downloaded bytes over a short time window, retains the previous sample across sparse updates and decays when subsequent observations show no download. Layer completion is independent of byte progress.

# Boundaries

No built-in service identities, copy, assets, commands or application-specific adoption logic live here. Never auto-upgrade releases, infer ownership from engine state, move application data or exceed typed template credential policy.

# Evidence

- `redeven:internal/managedwebservice/host_update_identity_test.go` - Reproduces stale digest; verifies running/stopped intent.
- `redeven:internal/managedwebservice/host_update_native_test.go` - Real process replacement, health, persisted identity, ready Open and cleanup. Install boundary is deterministic; no live npm qualification.
- `redeven:internal/managedwebservice/image_pull_docker_integration_test.go` - Opt-in `REDEVEN_IMAGE_PULL_DOCKER_TEST=1` starts a task-owned Docker-in-Docker daemon and throttled local registry with two unique layers. Verifies measured bytes/rate, persisted command/output, pinned cache and missing-image errors; removes only its daemon and volumes. Requires cached `docker:29-dind` and Desktop host networking. `REDEVEN_IMAGE_PULL_EVIDENCE` optionally exports the running operation for UI qualification.

- `redeven:internal/managedwebservice/install_admission_test.go` - Blocked Registry/Docker admission, changed identity, idempotent receipt and family exclusion.
