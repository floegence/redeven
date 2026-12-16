---
type: Architecture Contract
title: Independent Web Environment Center
tags: [architecture, desktop, gateway, web]
lifecycle: contract
reviewed_at: "2026-11-30"
---
# Summary

Desktop owns its local Runtime lifecycle. Web Center has one administrator, no registration, roles, organizations or user ACLs. Labels and hostnames confer no trust. Fence observations by revision and sequence so late results cannot navigate canceled tabs or cancel open routes.

# Contract

## Shared behavior and host ownership
`desktop/src/envcenter` shares routes, search, filters, recovery, ordering, cancellation and Gateway lists without Electron, Node filesystem or Web auth. Desktop uses existing lifecycle/windows independently of Center, preserving Welcome, navigation, preparation and shutdown. Web uses Center HTTP and browser tabs. No config/secret sync. `cmd/center-contracts` generates DTO/TS/schema bounds.

Refresh reads authority without creating intent.

## Server entry
Give Portal, Env and each child distinct HTTPS origins under one registrable domain/port with matching TLS. Bookmark directly. Offer localized manual selection on clipboard failure. Confirm only real writes.

Pair Center for Gateway access only after fingerprint review. Runtime records RuntimeID/origin/clientSPKI/scope/revision consent via `redeven web-binding apply --stdin --yes`. Flowersec mutual TLS 1.3 pins signed Runtime without inbound app TCP.

For each WSS upgrade Connector opens a fresh signed-service stream. Verify Runtime's short-lived leaf for exact pending browser origin and internal SNI against member root. Bind live Web consent, device, Runtime login and resource before Flowersec checks Origin and artifact. Revocation cancels session.

Bind operations to device/route. Require browser nonce, exact origins and bounded one-use handoff. Identical retries recover lost responses. Host-only cookies preserve Runtime password/MFA checks. Logout or security/source/route revocation cancels derived admissions and streams.

## Runtime and child applications
webbinding owns consent, webconnector pinned TLS, environmentcenter admin/directory/proxy. Require a separate stateless Connector. Check Unix peer UID before sharing admitted route credentials only. Center keeps admin, factors and master key. Direct adapter is test-only.

Private v2 control leases the worker. Await matching Center receipt for each SDK lookup key before connect. Center alone writes encrypted spend history. Schema 2→3 preserves credentials/audits. Never reuse uncertain spends or replay business HTTP. Center loss, logout or revocation closes streams. Readmit restarted workers. Systemd/Compose isolate unprivileged identities and deny workers Center state/TLS keys. Preserve bounded permission/capacity/compatibility/offline IPC codes against Runtime spoofing.

Give services, editor and viewers resource origins. Proxy retains parent credentials. Pin running editor and apply authenticated Runtime worker framing policy. Require scoped Flowersec for graphical access. Portal denies framing.

## Plugin application origins
Authenticated parent manages origins under shared pending/active limits. Reject duplicate pending origins as busy. Failed/canceled probes release capacity. DELETE fences late generations. Bind children to parent route/Runtime admission without management. Gateway certificates/CONNECT enforce namespace and target. Desktop credentials require trusted parent frame.

# Boundaries

Center sees application plaintext. Headers, loopback and SSH tunnels cannot authorize management.

Desktop owns SSH/WSL/local preparation. Web v1 excludes Cloud aggregation and local account/model delegation. Remote tools, Flower and graphics retain Runtime permission and platform checks.

# Evidence

- `desktop/tests/envCenterContract.test.ts`: host contracts, ordering, cancellation and dependency boundaries.
- `internal/localui/web_entry_transport_test.go` checks Gateway-only admission without target listener, direct HTTPS parity for paged Flower catalogs, stable-ID edit/delete, second-Runtime isolation and revocation.
- `internal/localui/center_browser_test.go` and `scripts/check_center_browser.mjs`: actual browser and optional physical/capacity qualification.
