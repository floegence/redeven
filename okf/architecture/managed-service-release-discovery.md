---
type: Runtime Contract
title: Managed service release discovery and version selection
tags: [architecture, web-services, releases, npm, oci, updates]
lifecycle: contract
reviewed_at: "2026-11-24"
---
# Summary

Registries supply candidates. Manager verifies identity, platform and plans in place. Cancel preserves state. Failed checks retain stale results without blocking actions or raising toasts. Only explicit verified submission starts work. Closing leaves it running.

# Contract

## Release discovery

`ReleaseCandidate` v2 records source, version, time, channel, trust, compatibility, immutable ID, verification, eligibility and installed relation. Host npm pins default, HTTPS registry, executable and public env. Keep tokens in requests or task `0600` npm files. Check managed Node compatibility and platform archive digest. Keep running/rollback versions. Independently of build Node review LTS and [security releases](https://nodejs.org/en/blog/vulnerability), verify sums with [release keys](https://github.com/nodejs/release-keys) and measure bytes/SHA-256.

Single-container OCI alone uses one release repo. Exhaust tag pages on success. Rank exact semvers descending then names. Browse ≤10,000 locally, first showing 100 plus installed/recommended. Verify manifests/platform on demand. Exact lookup keeps page. Hide failed scans. Never infer latest from partial data. Only ranked snapshots seed stale refresh.

Check Git tracking refs anonymously via published SDK. Recommend newer tag/digest only on matching repo, ref, path, template, family, deployment and image repo. Skip pin on conflict/outage. Verification, lookup and paging reuse discovery without changing templates, config or grants.

Adopt Git/library on verified repo/tag/platform/digest match. Freeze source/image. Recheck image, runtime and config revision at admission. Journal old/target release, source, state and config in `redeven.managed_service_update.v2` through verification. Keep secrets outside plans/journals. Commit binding/config together. Roll back inputs/runtime only.

## Install release validation

Admit verified unexpired choice. Recheck before effects. Fail on change/outage without retargeting. Verify npm version, SHA-512 and Node compatibility. Fill missing default integrity once. Resolve runtime digest. Verify OCI tag/platform digest. Keep digest-only `digest_verified` on restart/retry.

## Version interaction

Open unselected. Show installed ID, overrides, protected volumes, inputs and notices. Require fresh consent. Badge only fresh verified selectable newer stable releases. Failed recommendations grant nothing and raise no banner. Show registry errors. Filter locally. Explicit lookup separates missing tags from failures without selecting/submitting.

Running downgrades/unordered switches require stop authority and explicit stop-and-switch. Prepare first, verify and leave stopped. [Progress](managed-service-operation-progress.md) owns results.

# Boundaries

Keep library and sources independent. No content/credential mirroring or registry guarantees. Scope credentials per source.

# Evidence

- `redeven:internal/managedwebservice/release_discovery.go` - Source.

- `redeven:internal/envapp/ui_src/src/ui/pages/managedServiceUpdatePreparation.test.ts` - Review and rejection.
