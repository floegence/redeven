---
type: Architecture Boundary
title: ReDevPlugin Redeven adapters
tags: [architecture, plugins, adapters, ui]
lifecycle: contract
reviewed_at: "2026-12-04"
---
# Summary

Redeven binds authenticated sessions, source policy, business capabilities and placement to released ReDevPlugin. Market owns default transport;integration closes caller-owned package transport on failure/shutdown. Connector transports independently follow upstream pool lifecycle.

# Contract

## Host modules

Bind released Host inventory to persistent Runtime environment ID. New store uses its digest; one verified historical local partition keeps digest, instances and data. Ambiguous/mixed/mismatched ownership makes plugins unavailable. Direct/Gateway/authorized Cloud share the bound partition, not channel/user/permissions. Same-Runtime readers see installed plugins without sharing opt-in. Cloud needs live approved binding; revocation leaves installs and other entry points intact. Settings/secrets retain their owners.

Use released Core, Runtime, IO, Web, Connectivity, Secrets, Process, Background and ExternalPackage. Product supplies identity/policy/resources, checks effective permissions and package for management/actions. All sources use inspection and durable installation; platform state opaque.

## Network

### Cloud plugin Web surfaces

From configured `https://env-<id>.<zone>`, SDK opens `https://<window-key>.rdp-<id>.<zone>[:port]`. Route DNS/encrypted TCP to Runtime TLS listener; check SNI against HTTP authority, serve only released resource handler. SDK owns entry exchange, partitioned HttpOnly cookie, CSP, Connection-Allowlist, bridge and revocation. Cloud parent uses ordinary authentication. Region receives no package bytes/resource credentials.

Operator sets `REDEVEN_CLOUD_PLUGIN_INGRESS_DIR`: restricted `ingress.json` with `parent_origin`, numeric `listen`, optional `public_port` (default actual port); `identity.pem` leaf chain/key for exactly `*.rdp-<id>.<zone>`. Remote needs browser-reachable ingress terminating TLS at Runtime. Linked `.redeven.test`: `scripts/dev_desktop.sh` uses active profile binding, existing mkcert CA/leaf, dev wildcard and free loopback port per start. `TestCloudSurfaceIngressInstalledApplication` covers ticket/resource/close; `REDEVEN_TEST_CLOUD_PLUGIN_BROWSER=1` exercises two installed fixtures through open/interaction/reload/reopen.

### Host networking

Construct without I/O. Honor HTTP_PROXY/HTTPS_PROXY/ALL_PROXY either case, even empty/direct, and NO_PROXY host/IP/CIDR. Else macOS CFNetwork with bounded cancellable PAC, Linux OS route; remote uses its own env. Preserve route order/system TLS roots. Only bodyless GET/HEAD can advance after pre-connection dial failure. No invented direct fallback, TLS/protocol/unknown retry or write replay, including idempotency headers. Fresh HTTP/1 writes; cap 8 requests/origin, read pool 2 idle/30s. Proxy credentials stay on proxy hop.

## Reviewed connections

Inventory needs effective Read; review/approve/cancel/revoke need authenticated admin + RWX. Apply published classifier to exact cached session and nonempty private prefixes; reject metadata, unspecified or blanket ranges. Upstream binds address/destination/revision/expiry/lease/revocation. Install grants no connection. Review destinations/methods/prefixes/secret refs/expiry. Changed owner/package/revision/policy retires pending UI. Unknown approval needs authoritative refresh before writing. Close awaits cancellation, fences late replies; market failure cannot suppress reconciliation. Keep per-request quotas.

## Surfaces and origins

One Shell PluginPlatformClient, authenticated transport and shared placement scope. `surface.methods` receiver uses opening Read authority; registration/poll/response bind validated surface/gateway/bridge/frame generation. Each intent checks effect/policy/schema/confirmation. No implied write, new identity or second opening/catchup gate.

Trusted product entry + released key determine origin. Local UI/AppServer strip parent credentials before released handler. Desktop/Gateway/Center route product transport; platform owns assets/tickets/bridge. Ordinary HTTP loopback uses isolated handler at exact public parent/listener port, never management authority/private bridge.

# Boundaries

[Host boundary](redevplugin-boundary.md) and [lifecycle](redevplugin-package-lifecycle.md) own package/runtime contracts.

# Evidence

`internal/redevpluginintegration/` owns these product adapters.
