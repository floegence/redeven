---
type: Runtime Contract
title: Managed service release discovery and version selection
tags: [architecture, web-services, releases, npm, oci, updates]
lifecycle: contract
reviewed_at: "2026-11-24"
---
# Summary

Registries provide release candidates; Manager validates immutable identity, compatibility and reviewed update plans. Schema-v2 `ReleaseCandidate` carries source/version/time/channel, trust, compatibility, immutable identity, verification/selectability and installed relation. Verification cannot reorder visible rows. Cancellation changes no state; failed checks retain stale last success without blocking actions or toasts.

# Contract

## Release discovery

`ReleaseCandidate` v2 records source/version/time/channel, trust, platform compatibility, immutable identity, selectability and installed relation. Verification cannot reorder rows. Host npm declares exact default, HTTPS registry, executable and non-secret environment. Secret token stays in requests or task-owned `0600` npm files; never persist in argv, logs, hooks or cache keys. Scope compatibility to managed Node version and install directories to its platform archive digest. Redeven upgrades do not replace running or rollback installations. For managed Node (independent of build Node), review LTS and [security releases](https://nodejs.org/en/blog/vulnerability), verify signed checksums with [release keys](https://github.com/nodejs/release-keys) and measure each supported archive's size and SHA-256.

Only single-container OCI has one repository release identity. Exhaust same-repository tag pages before ranking exact semvers descending, then other tags by name. Advance cursors only on success. First view: top 100 plus installed/recommended; page locally, verify manifests/platform on demand. Apply 10,000 browse cap *after* ranking; partial views cannot claim latest. Never publish a failed scan's registry-order prefix. Only ranked snapshots can seed stale refresh. Exact lookup leaves pagination unchanged.

For an installed Git source, check accepted tracking ref anonymously through published SDK. Require same repository identity/ref/path/template/family/deployment before recommending a newer tag/digest in the installed image repository. Unavailable/conflicting source leaves pin unchecked. Reuse discovery for verify/lookup/pages without replacing template, configuration or grants.

Adopt a verified Git/library source only if repository, tag, platform and digest exactly match the selected image; otherwise retain instance definition. Freeze source and image in the plan; recheck image, effective runtime and config revision at admission. `redeven.managed_service_update.v2` journals old/target release, source, state and configuration through verification. Privately stage new secrets outside plans/journals. Commit instance binding and config together, never the library; rollback restores inputs/runtime, not app data.

## Install release validation

Persist a verified unexpired selection at admission; refresh exact identity before background effects. Changed/unavailable release fails the *accepted* operation. Check npm exact version, SHA-512 and Node compatibility; enrich missing default integrity once and resolve final runtime digest. Check OCI tag and platform digest; explicit digest-only review persists `digest_verified` across restart/retry. Never retarget a saved install.

## Version interaction

Opening the drawer selects nothing. Compare effective runtime including overrides, protected volumes, required inputs and notices; bind fresh consent to this plan. Show installed identity, not template default. Only fresh, verified, selectable newer stable release earns an update badge. A failed recommendation is not itself a banner or permission to install: require a verified selection or close. Registry errors remain visible. Typing filters locally; explicit lookup distinguishes missing tag from failure without selecting or submitting.

Running downgrades/unknown-order switches require explicit stop-and-switch: prepare first, verify target, leave stopped. Manager rejects missing stop authority. [Operation progress](managed-service-operation-progress.md) owns outcome. Browser assertions and wide/narrow localized screenshots cover review and rejection.

# Boundaries

Redeven does not mirror source content/credentials or guarantee registry availability. Private access uses credentials supplied for that exact source.

Only explicit submit requests execution. Selection, preparation and closing a drawer cannot create or cancel a backend lifecycle implicitly.

# Evidence

- `redeven:internal/managedwebservice/release_discovery.go` - Source.

- `redeven:internal/envapp/ui_src/src/ui/pages/managedServiceUpdatePreparation.test.ts` - Tests.
