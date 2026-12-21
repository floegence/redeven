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
`desktop/src/envcenter` shares routes, search, filters, recovery, order, cancellation and Gateway lists without Electron, Node filesystem or Web auth. Desktop independently retains Welcome, navigation, preparation, windows and shutdown. Web uses Center HTTP and browser tabs. No config/secret sync. Refresh creates no intent. `cmd/center-contracts` generates DTO/TS/schema bounds.

## Server entry
Serve Portal, Env and children at distinct bookmarkable HTTPS origins under one registrable domain/port with matching TLS. Offer localized manual selection on clipboard failure. Confirm actual writes only.

After fingerprint review pair for Gateway access. Record RuntimeID/origin/clientSPKI/scope/revision consent via `redeven web-binding apply --stdin --yes`. Flowersec mutual TLS 1.3 pins signed Runtime without inbound app TCP.

Open a fresh signed-service stream per WSS upgrade. Check short-lived Runtime leaf against member root, pending browser origin and internal SNI. Bind live consent, device, login and resource before Flowersec verifies Origin and artifact.

Require exact origins, device/route binding, browser nonce and bounded one-use handoff. Identical retries recover lost replies. Host-only cookies preserve Runtime password/MFA. Logout and security/source/route revocation terminate derived admissions and streams.

## Runtime and child applications
webbinding owns consent, webconnector pinned TLS and environmentcenter admin/directory/proxy. Require separate stateless Connector. Check Unix peer UID and share only admitted route credentials. Keep admin, factors and master key in Center. Direct adapter is test-only.

Private v2 control leases workers. Require Center receipt per SDK lookup key before connect. Only Center writes encrypted spend history. Schema 2→3 retains credentials/audits. Never reuse uncertain spends or replay business HTTP. Center loss closes streams. Readmit restarted workers. Systemd/Compose isolate unprivileged identities and deny workers state/TLS keys. Protect permission/capacity/compatibility/offline IPC codes from Runtime spoofing.

Isolate services/editor/viewers by resource origin. Keep credentials in proxy. Pin running editor and authenticated Runtime worker framing policy. Graphics require scoped Flowersec. Portal denies framing.

## Plugin application origins
Authenticated parent manages shared pending/active origin limits. Duplicate pending means busy. Failed/canceled probes release capacity. DELETE fences late generations. Bind children to parent route/Runtime admission without management. Gateway certificates/CONNECT enforce namespace and target. Require trusted parent frame for Desktop credentials.

# Boundaries

Center sees plaintext. Headers, loopback and SSH tunnels cannot authorize management. Desktop owns SSH/WSL/local preparation. Web v1 excludes Cloud aggregation and local account/model delegation. Runtime permission and platform checks still govern remote tools, Redi and graphics.

# Evidence

- `desktop/tests/envCenterContract.test.ts` checks hosts, ordering, cancellation and dependencies.
- `internal/localui/web_entry_transport_test.go` checks listener-free Gateway admission, direct HTTPS parity for paged Redi catalogs, stable-ID edits/deletes, Runtime isolation and revocation.
- `internal/localui/center_browser_test.go` and `scripts/check_center_browser.mjs` qualify browser and optional physical/capacity cases.
