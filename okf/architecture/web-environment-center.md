---
type: Architecture Contract
title: Independent Web Environment Center
tags: [architecture, desktop, gateway, web]
lifecycle: contract
reviewed_at: "2026-11-30"
---
# Summary

Desktop combines an environment center with its existing local Runtime lifecycle. Web Center has one administrator, with no registration, users, roles, organizations or user ACL service. Labels/hostnames grant no trust. Revisions/sequences fence observations; late completion cannot navigate canceled pending tabs or cancel open route owners.

# Contract

## Shared behavior and host ownership
Shared desktop/src/envcenter owns routes/search/filter/recovery/order/cancellation/Gateway lists. Desktop adapter calls existing lifecycle/windows; Web calls Center HTTP/browser tabs. Shared code imports neither Electron/Node filesystem nor Web auth. Desktop never contacts Center or changes Welcome/navigation/preparation/shutdown. Config/secrets do not sync. cmd/center-contracts generates exact DTO/TS/schema bounds.

Refresh reads authority, not new intent.

## Server entry
Portal, Env and each child use distinct HTTPS origins under one registrable domain/port with matching TLS. Bookmarks are direct. Clipboard denial/absence retains descriptor/manual localized selection; announce success only after actual write.

Center pairs as access-only Gateway after fingerprint confirmation. Runtime independently persists consent through redeven web-binding apply --stdin --yes, binding RuntimeID/origin/clientSPKI/scope/revision. Published Flowersec mutually authenticated TLS1.3 pins signed Runtime service; no inbound app TCP listener.

For a browser WSS upgrade, the Connector opens a fresh stream to that signed service. The Runtime issues a short-lived TLS leaf for the exact pending browser origin and its internal SNI name. The Connector verifies both names against the member trust root. Runtime admission binds the live Web binding, device, Runtime login and resource before Flowersec verifies Origin and authorizes the artifact. Revocation cancels the bound session.

Operations bind device/route. Browser nonce/exact origins/bounded redemption/single-use code complete handoff; response-loss same-request retry recovers one outcome. Host-only cookies never replace Runtime password/MFA. Logout/security/source/route revocation cancels derived admissions/streams.

## Runtime and child applications
webbinding owns consent, webconnector pinned TLS, environmentcenter admin/directory/proxy. Deployment requires separate stateless Connector via Unix socket with exact peer UID before credentials. Worker holds admitted route credentials only; Center retains admin/factors/master key. Direct adapter is test-only, never deployment fallback.

The v2 private control connection owns the worker lease. The worker submits each SDK lookup key to Center and waits for a matching receipt before connecting. Only Center writes the encrypted spend history; its database migrates from schema 2 to 3 without replacing credentials or audit records. Loss of confirmation never authorizes reuse. Center loss, logout or revocation closes streams. A restarted worker needs fresh admission. Never replay business HTTP. Systemd/Compose use distinct unprivileged identities; the worker cannot read Center state/TLS keys. IPC preserves bounded permission/capacity/compatibility/offline codes; Runtime payloads cannot invent worker errors.

Services/editor/graphical viewers use resource origins; trusted proxy retains parent credentials. Editor pins running instance. Graphical access requires scoped Flowersec. Child framing follows authenticated Runtime policy for editor workers; Portal denies framing.

## Plugin application origins
Authenticated parent operations prepare/revoke origins under shared pending/active capacity. Duplicate pending origin is busy; failed/canceled probes release reservation. DELETE fences pending work so late probes cannot revive/replace generations. Each child binds parent route/Runtime admission and cannot call management APIs. Gateway certificates/CONNECT enforce exact namespace/target. Desktop credentials attach only to trusted parent frame.

# Boundaries

Center is trusted with plaintext application traffic. This is not browser-to-Runtime encryption against Center. Forwarded headers, loopback, SSH tunnels and browser-supplied headers cannot create management authority.

Web v1 does not implement Desktop SSH/WSL/local preparation, Cloud aggregation or local account/model delegation. Existing Desktop capabilities retain their owners. Remote terminal/files/Git/monitoring/container/Flower and graphical capabilities retain ordinary Runtime permissions and platform conditions.

# Evidence

- `desktop/tests/envCenterContract.test.ts`: host contracts, ordering, cancellation and dependency boundaries.
- `internal/localui/web_entry_transport_test.go`: Gateway-only admission without a target listener; authenticated browser coverage also opens direct HTTPS on the same Runtime, compares paginated Flower catalogs across routes, edits and deletes by stable ID, and checks isolation and revocation with a second Runtime.
- `internal/localui/center_browser_test.go` and `scripts/check_center_browser.mjs`: actual browser and optional physical/capacity qualification.
