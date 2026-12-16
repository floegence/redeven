---
type: Runtime Contract
title: Managed service release discovery and version selection
tags: [architecture, web-services, releases, npm, oci, updates]
lifecycle: contract
reviewed_at: "2026-11-24"
---
# Summary

Registries supply candidates. Manager verifies release identity, platform and plans. Verification preserves row order. Cancellation leaves state intact. Failed checks retain stale results from the last success without blocking actions or producing error toasts.

# Contract

## Release discovery

`ReleaseCandidate` v2 records source, version, time, channel, trust, compatibility, immutable identity, verification, selectability and installed relation. Host npm pins default, HTTPS registry, executable and public environment. Restrict tokens to requests or task `0600` npm files. Scope compatibility to managed Node and installations to its platform archive digest. Preserve running and rollback versions across upgrades. Independently of build Node, review LTS and [security releases](https://nodejs.org/en/blog/vulnerability), check signed sums with [release keys](https://github.com/nodejs/release-keys) and measure each archive’s bytes and SHA-256.

Only single-container OCI has one release repository. Exhaust its tag pages, advancing on success. Rank exact semvers descending then names, cap browsing at 10,000 and show 100 plus installed/recommended first. Page locally and verify manifests/platform on demand. Exact lookup preserves pagination. Never claim latest from partial data or expose failed scans. Only ranked snapshots can seed stale refresh.

Check installed Git tracking refs anonymously via published SDK. Recommend a newer tag/digest only for matching repo, ref, path, template, family, deployment and image repository. On conflict or unavailability leave the pin unchecked. Verification, lookup and paging reuse discovery without changing templates, config or grants.

Adopt Git/library sources only on verified repository, tag, platform and digest match. Freeze source and image, rechecking image, effective runtime and config revision at admission. Journal old/target release, source, state and config through verification in `redeven.managed_service_update.v2`. Stage secrets privately outside plans/journals. Commit instance binding and config together. Rollback restores inputs/runtime only.

## Install release validation

Save a verified unexpired choice at admission. Recheck before effects. Changes or outages fail the accepted operation without retargeting. Verify npm version, SHA-512 and Node compatibility, filling missing default integrity once and resolving final runtime digest. Check OCI tag and platform digest. Preserve explicit digest-only `digest_verified` on restart/retry.

## Version interaction

Open unselected. Show installed identity, effective overrides, protected volumes, inputs and notices. Require fresh plan consent. Badge only verified, selectable newer stable releases from fresh checks. Failed recommendations alone raise no banner or grant. Show registry errors. Filter locally and use explicit lookup to distinguish absent tags from failures without auto-selection or submit.

For running downgrades or unordered switches require stop authority and explicit stop-and-switch. Prepare first, verify and leave stopped. [Operation progress](managed-service-operation-progress.md) owns results.

# Boundaries

Keep library and sources independent. No content/credential mirroring or registry guarantees. Use source-specific credentials. Only explicit submit with verified selection starts work. Closing cannot cancel it.

# Evidence

- `redeven:internal/managedwebservice/release_discovery.go` - Source.

- `redeven:internal/envapp/ui_src/src/ui/pages/managedServiceUpdatePreparation.test.ts` - Tests. Browser checks and localized wide/narrow screenshots cover review and rejection.
