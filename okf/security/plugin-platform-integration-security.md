---
type: Security Contract
title: Plugin platform integration security
tags: [security, plugins, permissions, local-ui]
lifecycle: contract
reviewed_at: "2026-11-13"
---
# Summary

ReDevPlugin accepts authenticated host identity and source policy, never browser-claimed trust. Resolve only stored channel metadata with exact nonempty channel/user/environment identities. Cache by owner-session hash; all four hashes must match. Canonical HTTP route: /_redevplugin/api/plugins.

# Contract

## Sessions and permissions
process.local is an explicit high-risk grant, rechecked by method on every Worker Process Broker call. Hosts inherit neither the complete Redeven environment nor session cookies/plugin tokens/credentials. [Process sessions](../architecture/plugin-process-sessions.md) owns lifecycle.

No guessed owner sweeps or local teardown registries.

Resolve method effects before local policy clamps; shared runtime management stays admin-only. Plugin Center reads grants and explicit policies via released APIs, never registry writes/default catalog grants. Catalog identity is not permission. Official/community classifies repository origin for display only.

## Package and network admission

Reject malformed packages, fabricated provenance, mismatched owner/scope, unapproved source change or same-version byte replacement. Inspect exact source/identity/version/hash/contracts. [Package lifecycle](../architecture/redevplugin-package-lifecycle.md) owns consent and durable receipts; no publisher-signature or release-reference admission. Installation never substitutes for permissions or revocation.

VPN/proxy/enterprise DNS are routes, not trust. Preserve source/redirect/integrity checks and granted HTTPS destinations/methods. No private-prefix bypass or ambient credentials. Construction performs no discovery. TLS/proxy/timeout failure affects only that operation; proxy credentials stay on hop. Never retry an uncertain write.

## Confirmation and runtime trust
Validate capability preflight against the Host-known response schema before confirmation. Reserved redevplugin.capability.risk_plan.* values must satisfy strict v1: reject unknown/malformed reserved versions without generic fallback. Replacement/replay needs new confirmation.

Descriptors bind version/target/IPC/WASM ABI/artifact hash. Darwin Developer ID signing precedes product digest/Sigstore evidence; Desktop signing preserves those nested bytes. Startup cannot trust a digest computed from its own field binary.

Business adapters run only after platform lifecycle/permission/confirmation/lease/quota/revocation/audit resolution. Never expose raw errors, tokens/secrets/cookies/query strings/absolute paths/full URLs in public or durable diagnostics.

## Web isolation

Distinct plugin origins use published handler; strip parent auth before delegation. Desktop checks actual frame origin. For frameless workers require exact private initiator origin and owning Runtime partition, never frame-only host/Tessiven claims. Contextless main-process `session.fetch` requires no frame/WebContents/initiator, exactly one matching pre-existing bridge token from owning session and exact private destination. Missing provenance denies.

Center binds child route to authenticated parent and cancels preparation on revoke. Gateway checks exact namespace/target. User-activated pointer lock changes no sandbox/network rules; port/generation observations are presentation only. Hide, blur or retirement releases it. Plugin DOM grants no host filesystem/process/credentials or management access; upstream owns asset sessions, bridge, permissions and revocation.

# Boundaries

Desktop control tokens, direct sessions, Gateway/RCPP credentials and Flower grants are not ambient plugin authority. Redeven adapters may narrow authority, never mint platform tokens, weaken routes, edit opaque state or replace released brokers.

# Evidence

- `redeven:internal/redevpluginintegration/session_adapter.go:1` - Source.
- `redeven:internal/redevpluginintegration/adapters_test.go:1` - Tests.
- `redeven:desktop/scripts/fixtures/codespace-bridge-session.ts`: real Electron main fetch/native routes use production policy; native qualification checks allowed and denied requests.
