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
- Host npm declares exact default, HTTPS registry, executable, optional Secret token and non-secret environment. Tokens exist only in requests/task-owned `0600` npm files, never persistent state, argv, logs, hooks or plaintext cache keys. Compatibility/stopped-state checks remain backend-owned.
- Host npm compatibility snapshots are scoped to the managed Node version. Install directories also bind the official platform archive digest, so a new installation cannot reuse an old runtime or overwrite a rollback target. A Redeven upgrade alone does not replace existing installations or running processes.
- When updating the managed Node pin, review the supported LTS line and [upstream security releases](https://nodejs.org/en/blog/vulnerability), verify the signed checksum list with the [Node release keys](https://github.com/nodejs/release-keys), and check every supported archive's actual size and SHA-256. This pin is independent of the build toolchain.
- Single-container OCI discovers its repository; Compose has no single release identity. Consume cursors only after successful pages. After a failed recommendation check, disable install until verified selection or closing the template flow.
- For installed Git-sourced containers, fresh discovery checks the accepted tracking ref anonymously via the published template SDK. Only the same repository identity, ref, path, template, family and deployment may recommend a newer revision's tag and platform digest in the installed image repository. An unavailable or conflicting source leaves the saved pin unchecked for discovery; it is not an upgrade suggestion. Verification, lookup and pagination reuse that view; no template file, permission, configuration or instance binding is replaced.
- OCI registry pages are not release-ordered. Follow same-repository pagination to exhaustion for tag names only, then rank exact semantic versions descending before limiting the catalog. Non-version tags follow in deterministic name order, not claimed publication order. The first view includes the top 100 plus installed and recommended tags; scrolling pages through the scoped index without more registry reads. Manifest and platform verification remain on demand.
- The 10,000-candidate browse limit applies after ranking. Larger catalogs are partial, keep exact tag lookup, and background checks do not materialize their remaining pages or label a visible tag latest. A failed or over-budget scan never publishes a registry-order prefix. Snapshots predating ranked discovery cannot seed an OCI view; ranked snapshots can be shown stale while refreshing. Exact lookup does not modify pagination; selection still requires scoped, expiring review and a digest recheck.
- A single-container Git update can adopt a newer verified source from discovery or the saved library only when its declared repository, tag, platform and digest match the selected image exactly. Otherwise the instance keeps its bound definition. The plan freezes the source and image together; admission rechecks the image, instance configuration revision and effective runtime identity. Applying a plan never updates the shared library.
- The `redeven.managed_service_update.v2` journal retains old/target release, source, state and configuration until verification. New secret inputs are privately staged, not included in plans or journals. Commit switches the instance binding and configuration together; rollback restores the old inputs and runtime, not application data.

## Install release validation
Admission reads a verified, unexpired candidate locally and persists its exact identity. The background operation refreshes Registry metadata before runtime effects; changed/unavailable releases fail the accepted operation. npm verifies exact version, SHA-512 integrity and Node compatibility, enriches missing default integrity once and resolves the final runtime digest before launch. OCI validates tag plus pinned platform digest; explicitly reviewed digest-only verification persists `digest_verified` in ReleaseIdentity so a missing tag cannot silently change that choice on retry/restart. Later recommendations never retarget a saved install.

## Version interaction
- Installed version opens the drawer without selecting a result. The version directory and selected details scroll independently; actions stay visible. Compare the effective runtime after applying saved overrides and protect managed data volumes. Show changed settings, newly required inputs and outstanding notices inline; bind runtime consent and new inputs to this plan. No separate source-review step is required.
- Installed versions identify the current release, not template defaults. A source-based update badge requires a fresh check and a verified, selectable, newer stable release. A failed template recommendation check adds no banner or replacement text. Registry failures that affect choosing a release remain visible. Divergence from a community template's install default is not a risk; downgrade, compatibility, changed digest and required acknowledgements retain their own checks.
- Typing filters locally. For an unlisted OCI tag, Enter or the lookup action explicitly checks the registry. Missing tags and registry failures are distinct; neither changes the selected release or submits an update.
- For a running service, a downgrade or unknown-order switch requires an explicitly labeled stop-and-switch action. Prepare the artifact first, verify the target, and leave it stopped. Without stop authorization Manager rejects the running-service switch. [Operation progress](managed-service-operation-progress.md) owns the single operation's handoff and outcome.
- Browser qualification visually reviews light/dark wide/narrow screenshots with notices, stop guidance, preparation/rejection and long translations; screenshots supplement assertions.

# Boundaries

Redeven does not mirror source content/credentials or guarantee registry availability. Private access uses credentials supplied for that exact source.

Only explicit submit requests execution. Selection, preparation and closing a drawer cannot create or cancel a backend lifecycle implicitly.

# Evidence

- `redeven:internal/managedwebservice/release_discovery.go` - Source.

- `redeven:internal/envapp/ui_src/src/ui/pages/managedServiceUpdatePreparation.test.ts` - Tests.
