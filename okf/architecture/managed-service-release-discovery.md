---
type: Runtime Contract
title: Managed service release discovery and version selection
tags: [architecture, web-services, releases, npm, oci, updates]
lifecycle: contract
reviewed_at: "2026-11-23"
---
# Summary

Registries provide release candidates; Manager validates immutable identity, compatibility and reviewed update plans. Schema-v2 `ReleaseCandidate` carries source/version/time/channel, trust, compatibility, immutable identity, verification/selectability and installed relation. Verification cannot reorder visible rows. Cancellation changes no state; failed checks retain stale last success without blocking actions or toasts.

# Contract

## Release discovery
- Host npm declares exact default, HTTPS registry, executable, optional Secret token and non-secret environment. Tokens exist only in requests/task-owned `0600` npm files, never persistent state, argv, logs, hooks or plaintext cache keys. Compatibility/stopped-state checks remain backend-owned.
- Host npm compatibility snapshots are scoped to the managed Node version. Install directories also bind the official platform archive digest, so a new installation cannot reuse an old runtime or overwrite a rollback target. A Redeven upgrade alone does not replace existing installations or running processes.
- When updating the managed Node pin, review the supported LTS line and [upstream security releases](https://nodejs.org/en/blog/vulnerability), verify the signed checksum list with the [Node release keys](https://github.com/nodejs/release-keys), and check every supported archive's actual size and SHA-256. This pin is independent of the build toolchain.
- Single-container OCI discovers its repository; Compose has no single release identity. Consume cursors only after successful pages. After a failed recommendation check, disable install until verified selection or closing the template flow.
- `managed_service_update_v2` is the sole old/target/phase journal; failure restores verified prior release/binding. [Version interaction](#version-interaction) owns selection, notices, stop guidance and handoff.

## Install release validation
Admission reads a verified, unexpired candidate locally and persists its exact identity. The background operation refreshes Registry metadata before runtime effects; changed/unavailable releases fail the accepted operation. npm verifies exact version, SHA-512 integrity and Node compatibility, enriches missing default integrity once and resolves the final runtime digest before launch. OCI validates tag plus pinned platform digest; explicitly reviewed digest-only verification persists `digest_verified` in ReleaseIdentity so a missing tag cannot silently change that choice on retry/restart. Later recommendations never retarget a saved install.

## Version interaction
- Installed version opens the drawer; never auto-select the first result. Keep service/current-version header, restored candidates during refresh and one scrolling viewport. Notices stay below the list without shifting prior rows; footer links to outstanding confirmation.
- Downgrades/unknown ordering follow Manager stopped-state requirements. [Operation progress](managed-service-operation-progress.md) owns completion/failure/cleanup without drawer polling or another lifecycle.
- Browser qualification visually reviews light/dark wide/narrow screenshots with notices, stop guidance, preparation/rejection and long translations; screenshots supplement assertions.

# Boundaries

Redeven does not mirror source content/credentials or guarantee registry availability. Private access uses credentials supplied for that exact source.

Only explicit submit requests execution. Selection, preparation and closing a drawer cannot create or cancel a backend lifecycle implicitly.

# Evidence

- `redeven:internal/managedwebservice/release_discovery.go` - Source.

- `redeven:internal/envapp/ui_src/src/ui/pages/managedServiceUpdatePreparation.test.ts` - Tests.
