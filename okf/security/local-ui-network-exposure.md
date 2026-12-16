---
type: Security Contract
title: Local UI exposure, HTTPS identity and explicit certificate changes
tags: [security, local-ui, desktop, env-app, flowersec]
lifecycle: contract
reviewed_at: "2026-11-04"
---
# Summary

Runtime owns listeners, saved HTTPS identity and admission. Desktop settings apply next start. On signing failure retain only addresses covered by the prior valid leaf, report certificate_refresh_failed and retry. Startup cannot create or repair identity or downgrade to HTTP.

# Contract

## Network exposure
### HTTPS certificate ownership
Explicit [certificate actions](#certificates) affect future starts. Keep running TLS and sessions.

### Listener and origin boundary
Accept only canonical bound authorities. HTTP loopback routes exact current parent/port-derived plugin origins solely to the released Web resource handler without parent credentials or management. Reject removed parents, other ports, network-only routes and HTTPS there. Platform checks asset session, origin, ticket and lifetime. flowersec-private-loopback/1 grants no public access.

### Native Desktop default-port recovery
Only native launch with saved localhost:23998 and no one-start bind can opt into --local-ui-default-port-fallback. Exclude custom/numeric/network/wildcard overrides and unrelated errors. Bookmarks stay fixed.

### Network changes and current reports
Refresh enabled interfaces every 2s with explicit lists even when empty. Never publish private management URLs or substitute private endpoints. Failures affect availability only.

### Admission and lifecycle
Require nonloopback or wildcard address, fixed nonzero port and effective password. Fail on occupied explicit ports. Flowersec owns admission, sessions, liveness, dispatch, close and leases.

### Server-owned access configuration
[Two-factor](runtime-two-factor-authentication.md) owns credentials, migration, TOTP, recovery, replay and revocation. Password changes apply next start. MFA blocks clearing, replacement and HTTPS downgrade. Roll back verifier changes on catalog-save failure.

## Certificates
### Identity and trust
Use explicit local-authority device-ca generate/status. Export public certificates only.

### Explicit certificate changes
Require --confirm for import/regenerate/remove. Reject malformed or extra PEM, trailing text, encrypted/mismatched keys, invalid dates/chains, missing SAN or failed server auth. Interruption recovery guarantees neither trust rollback nor power-loss durability.

### Coverage during network changes
Publish refresh snapshots atomically. Strictly preflight saved identity at startup and on explicit check.

### Desktop interaction and private input
Show validity, expiry and system trust separately. Expand paths, fingerprint and bounded selectable diagnostics. Warn before saving unusable next-start identity.

# Boundaries

Install trust explicitly outside startup. Explain secure-context requirements without bypass. Private Desktop requires exact preload provenance and numeric loopback even with public HTTP. Desktop acquires private files and manages identity. Runtime validates it. Certificate actions cannot silently restart, install trust or expose keys to the renderer.

# Evidence

internal/localui/public_address_refresh.go and public_address_refresh_test.go cover refreshed identity/public snapshots.
