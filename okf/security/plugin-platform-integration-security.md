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
Recheck explicit high-risk `process.local` by method on each Worker Process Broker call. Exclude full host environment, cookies, plugin tokens and credentials. [Process sessions](../architecture/plugin-process-sessions.md) owns teardown. Never guess owners or maintain teardown registries.

Resolve method effects before local clamps. Reserve shared management for admins. App Center reads grants and explicit policies via released APIs only. Catalog presence grants nothing. Official/community indicates origin only.

## Package and network admission

Check exact source, identity, version, hash and contracts. Reject malformed packages, invented provenance, owner/scope mismatch, unapproved source changes and same-version byte changes. [Package lifecycle](../architecture/redevplugin-package-lifecycle.md) owns consent and receipts. Publisher signatures, release references and installation confer no admission or permission override.

VPN, proxy and enterprise DNS retain source, redirect, integrity and HTTPS method/destination checks. No private-prefix bypass, ambient credentials or construction-time discovery. Limit TLS/proxy/timeout failures to that operation. Keep proxy credentials on hop. Never retry uncertain writes.

## Confirmation and runtime trust
Validate preflight against host response schema. Require strict v1 for `redevplugin.capability.risk_plan.*`. Reject malformed or unknown reserved versions. Reconfirm replacement/replay.

Bind descriptor version, target, IPC, WASM ABI and hash. Darwin Developer ID precedes product digest/Sigstore. Desktop preserves signed nested bytes. Never trust a field binary's self-computed digest.

Run adapters after platform lifecycle, permission, confirmation, lease, quota, revocation and audit checks. Exclude raw errors, secrets, tokens, cookies, queries, absolute paths and full URLs from public or durable diagnostics.

## Web isolation

Strip parent auth before published handler delegation to distinct origins. Verify actual Desktop frame origin. Frameless workers need exact private initiator and owning Runtime partition. Reject frame-only host/Tessiven claims. Contextless `session.fetch` requires no frame, WebContents or initiator, exactly one matching pre-existing owning-session bridge token and exact private destination. Deny missing provenance.

Center binds children to authenticated parent and cancels preparation on revoke. Gateway checks namespace and target. User-activated pointer lock preserves sandbox and network limits. Release on hide, blur or retirement. Port/generation are display only. DOM grants no filesystem, process, credentials or management. Upstream owns assets, bridge, permissions and revocation.

# Boundaries

No ambient Desktop, direct, Gateway/RCPP or Flower authority. Adapters can narrow grants only. Never mint tokens, weaken routes, edit opaque state or replace brokers.

# Evidence

- `redeven:internal/redevpluginintegration/session_adapter.go:1` - Source.
- `redeven:internal/redevpluginintegration/adapters_test.go:1` - Tests.
- `redeven:desktop/scripts/fixtures/codespace-bridge-session.ts`: real Electron main fetch/native routes use production policy; native qualification checks allowed and denied requests.
