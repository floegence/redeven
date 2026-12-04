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

At startup the Runtime inspects the upstream Host inventory and opens it with a binding to its persistent environment ID. New stores use an environment digest derived from that ID. A single verified historical local partition keeps its original digest, instance IDs and data. A mismatched binding, unknown partition or mixed ownership makes the plugin subsystem unavailable until ownership is resolved. Direct, Gateway and authorized Cloud sessions address the bound partition and retain their own user, permissions and channel.
Construct the released Host with Core, Runtime, IO, Web, Connectivity, Secrets, Process, Background and ExternalPackage modules. Product adapters supply authenticated identity, policy and resources. All sources share package inspection and durable installation; platform state stays opaque.

An authenticated reader of the same Runtime sees its installed plugins without a separate sharing setting. Cloud access requires a live session for the current approved binding. Management and plugin actions retain their effective permission and package checks. Losing Cloud access does not change installations, direct access or Gateway access. User settings and secrets keep their own owners.

## Network

### Cloud plugin Web surfaces

An environment's installed plugin UI can use a dedicated Runtime TLS listener. For the exact configured Cloud parent `https://env-<id>.<zone>`, the released SDK opens `https://<window-key>.rdp-<id>.<zone>[:port]`. DNS and TCP routing must deliver these names to that Runtime. The listener checks TLS SNI against the HTTP authority and serves only the released resource handler. The SDK's entry exchange, partitioned HttpOnly cookie, CSP, Connection-Allowlist, bridge and revocation govern the window. The Region control plane receives no package content or resource credentials.

`REDEVEN_CLOUD_PLUGIN_INGRESS_DIR` identifies an operator-provisioned directory containing `ingress.json` with `parent_origin`, numeric `listen` address and optional `public_port`. `identity.pem` contains the leaf chain and private key for exactly `*.rdp-<id>.<zone>`. Use restricted file permissions. The default advertised port is the listener's actual TCP port. A remote deployment needs browser-reachable DNS and TCP ingress, with TLS termination at the Runtime. Port forwarding may carry encrypted TCP. The parent origin uses its ordinary authenticated Cloud session.

For an already linked local `.redeven.test` environment, `scripts/dev_desktop.sh` provisions this deployment from the profile's active binding and existing development mkcert CA. The local dev wildcard resolves to the development host. The launcher reuses the profile's leaf certificate and selects an available loopback port on each start. Run `TestCloudSurfaceIngressInstalledApplication` for ticket, resource and close coverage. `REDEVEN_TEST_CLOUD_PLUGIN_BROWSER=1` adds Chromium open, interaction, reload and reopen against two installed fixtures.

### Host networking
hostnetwork constructs without I/O. Explicit HTTP_PROXY/HTTPS_PROXY/ALL_PROXY either case,including empty/direct,plus standard NO_PROXY hostname/IP/CIDR. Otherwise macOS uses CFNetwork/bounded cancellable PAC,Linux normal OS routing;remote Runtime its own environment. Preserve configured route order. Only bodyless GET/HEAD may advance after pre-connection dial failure;no invented direct fallback,TLS/protocol/unknown retry or write replay even with idempotency header. Writes use freshHTTP1;transport cap8requests/read pool2idle per origin/30s.

Keep TLS/system roots;proxy credentials stay proxy-hop only.

## Reviewed connections
Inventory requires effective Read;review/approve/cancel/revoke authenticated admin+RWX. Exact cached session/nonempty private prefixes pass published destination classifier;deny metadata/unspecified/blanket prefixes. Upstream binds address/destination/revision/expiry/lease/revoke;install grants no connection.

Review installed destinations, methods, prefixes, secret references and expiry. Owner/package/revision/policy changes retire pending UI. Unknown approval requires authoritative refresh before further writes. Close awaits cancellation and fences late replies. Market failure cannot suppress reconciliation. Qualification retains released per-request quotas.

## Surfaces and origins
One Shell PluginPlatformClient/authenticated transport/shared scope owns placement. surface.methods receiver uses opening Read authority and registers/polls/responds only within validated surface/gateway/bridge/frame generation. Each intent still checks effect/policy/schema/confirmation;receiver grants no write authority. Placement/recovery cannot become identity,permission or second opening/catchup gate.

Derive origins only from trusted product entry and released origin key. Local UI/AppServer strip parent credentials before released handler;Desktop/Gateway/Center route product transport. Platform owns assets/tickets/bridge. Ordinary HTTP loopback uses same isolated handler with exact current public parent/listener port,not management authority/private-bridge fallback.

# Boundaries

[Host boundary](redevplugin-boundary.md) and [lifecycle](redevplugin-package-lifecycle.md) define package/runtime ownership.

# Evidence

`internal/redevpluginintegration/` owns these product adapters.
