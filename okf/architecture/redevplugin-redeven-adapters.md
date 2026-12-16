---
type: Architecture Boundary
title: ReDevPlugin Redeven adapters
tags: [architecture, plugins, adapters, ui]
lifecycle: contract
reviewed_at: "2026-12-04"
---
# Summary

Redeven adapts authenticated sessions, source policy, business capabilities and placement to released ReDevPlugin. Market owns default transport. Integration closes caller package transport on failure or shutdown. Upstream pools own connector transports independently.

# Contract

## Host modules

Bind inventory to persistent Runtime environment ID. Use its digest for new stores. Retain digest, data and instances in one verified historical local partition. Reject ambiguous or mismatched ownership. Direct/Gateway/Cloud readers share installs only. Isolate channels, users, permissions, opt-in, settings and secrets. Cloud needs live binding. Revocation preserves other routes and installs.

Use published Core, Runtime, IO, Web, Connectivity, Secrets, Process, Background and ExternalPackage. Supply identity, policy and resources. Check permissions and package for management/actions. Inspect all sources, install durably, keep platform state opaque.

## Network

### Cloud plugin Web surfaces

SDK maps `https://env-<id>.<zone>` to `https://<window-key>.rdp-<id>.<zone>[:port]`. Route DNS/encrypted TCP to Runtime TLS. Verify SNI against HTTP authority. Serve released resource handler only. SDK owns entry exchange, partitioned HttpOnly cookie, CSP, Connection-Allowlist, bridge and revocation. Parent authenticates normally. Region gets no bytes or resource credentials.

Operator sets `REDEVEN_CLOUD_PLUGIN_INGRESS_DIR`: restricted `ingress.json` with `parent_origin`, numeric `listen`, optional `public_port` (default actual port); `identity.pem` leaf chain/key for exactly `*.rdp-<id>.<zone>`. Remote needs browser-reachable ingress terminating TLS at Runtime. Linked `.redeven.test`: `scripts/dev_desktop.sh` uses active profile binding, existing mkcert CA/leaf, dev wildcard and free loopback port per start. `TestCloudSurfaceIngressInstalledApplication` covers ticket/resource/close; `REDEVEN_TEST_CLOUD_PLUGIN_BROWSER=1` exercises two installed fixtures through open/interaction/reload/reopen.

### Host networking

Construct without I/O. Honor HTTP_PROXY/HTTPS_PROXY/ALL_PROXY either case, even empty/direct, and NO_PROXY host/IP/CIDR. Else macOS CFNetwork with bounded cancellable PAC, Linux OS route; remote uses its own env. Preserve route order/system TLS roots. Only bodyless GET/HEAD can advance after pre-connection dial failure. No invented direct fallback, TLS/protocol/unknown retry or write replay, including idempotency headers. Fresh HTTP/1 writes; cap 8 requests/origin, read pool 2 idle/30s. Proxy credentials stay on proxy hop.

## Reviewed connections

Read inventory with effective Read. Review/approve/cancel/revoke require authenticated admin + RWX. Apply the published classifier to the exact cached session and nonempty private prefixes. Reject metadata, unspecified or blanket ranges. Upstream binds address/destination/revision/expiry/lease/revocation. Install grants no connection. Review methods, destinations, prefixes, secret references and expiry. Owner/package/revision/policy changes retire drafts. Reconcile unknowns before writes even during market failure. Close awaits cancellation and fences replies. Enforce per-request quotas.

## Surfaces and origins

One Shell PluginPlatformClient, authenticated transport and shared placement scope. `surface.methods` receiver uses opening Read authority; registration/poll/response bind validated surface/gateway/bridge/frame generation. Each intent checks effect/policy/schema/confirmation. No implied write, new identity or second opening/catchup gate.

Trusted product entry + released key determine origin. Local UI/AppServer strip parent credentials before released handler. Desktop/Gateway/Center route product transport; platform owns assets/tickets/bridge. Ordinary HTTP loopback uses isolated handler at exact public parent/listener port, never management authority/private bridge.

# Boundaries

[Host boundary](redevplugin-boundary.md) and [lifecycle](redevplugin-package-lifecycle.md) own package/runtime contracts.

# Evidence

`internal/redevpluginintegration/` owns these product adapters.
