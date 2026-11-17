---
type: Architecture Boundary
title: ReDevPlugin host integration boundary
tags: [architecture, dependencies, plugins, release]
lifecycle: contract
reviewed_at: "2026-11-16"
---
# Summary

Redeven consumes coordinated published ReDevPlugin Go/npm/Rust/machine artifacts. Product adapters never recreate upstream identity, runtime, permissions or storage. Failed binding grants nothing; panics release admission and stay contained. Cached identity/presentation cannot replace current owner authority.

# Contract

## Ownership and availability

Upstream owns package/hash validation, registry/inspection, permissions/confirmation, tokens/assets, sandbox/bridge, settings/intents, execution/events, storage/network/secrets, IPC/WASM/supervision, quotas/revocation and releases. Pin one release across manifests/tests, without frontend downgrade. Bound bootstrap credentials before readiness. [Packages](redevplugin-package-lifecycle.md), [adapters](redevplugin-redeven-adapters.md), [storage](storage-ownership.md), [workflows](automation-workflows.md) and [plugin Flower](../ai/flower-plugin-conversations.md) own their domain contracts. schedule/agent.work/agent.conversation protocols remain upstream; canonical Flower and business admission/context remain product.

Plugin failure preserves ordinary work. RUNTIME_UNAVAILABLE executes nothing; rejected writes report not_committed; unreadable inventory is not empty. Initialization has a 10s budget. Cancellation fences late results/closes integration; failure unwinds without hiding cancellation. Incompatible opaque state stays unchanged.

Released transports honor request-time proxy/PAC and OS DNS/VPN; private/synthetic addresses alone do not deny. Upstream enforces destination/redirect/origin, byte/hash/cancel limits and current method/grant/revision/quota/revoke. Explicit address bindings remain; granted HTTPS without them uses the released factory. Downloads grant no execution. Web v9 mounts published origins/handlers without reinterpretation, DOM translation, package rewriting or ambient credentials.

## Runtime and authoring

[Build tooling](../operations/redevplugin-cross-build.md) owns the pinned Rust/C/link toolchain, probes/cache/cancellation. Upstream owns actors, fresh invocation, bounded modules/fuel and signed deadlines. Distinguish cold preparation from warm timing. Pure Web needs no Worker forwarding; unused Surface methods cause no polling, and the last receiver drains calls/cancellation. Slots/frames/origins and opening/authority/resource/business traffic remain separate. Receiver silence is no overall latency evidence.

[Package lifecycle](redevplugin-package-lifecycle.md) owns authoring/inspection/receipts. Generated Skills call the published CLI and grant nothing. Retain opaque workspace/artifact/inspection/request/instance references. Failed status is not absence or permission to install again; preview/formal grants are independent and draft deletion preserves installed plugins.

Resolve cwd from current owner-bound SourceScope, never a retained path. Missing source fails PLUGIN_WORKSPACE_UNAVAILABLE before admission without widening. Flower approval applies. Accepted reads/builds retain user/environment/live authority without minting sessions; preview/install need fresh channels. Disconnected artifacts remain reviewable. Author locks are atomically close-on-exec; never bypass locks/delete state. Preserve refresh selection/JSON/singleflight; review unknown effects. Relative tools use source cwd/published CLI. Artifact history/placement policies cannot weaken external version/exact-byte rules.

## Web resources and review

Direct Surface storage/settings use published SDK/resource lifetimes. Binary/WS and parent query/event/cancel bind exact gateway/scope/session ceilings/grants/quotas/revocation; malformed/stale/plugin-origin cannot reach management. Enforce read-only ceilings before effects and SQL path/value/complexity/concurrency limits. INVALID_RESPONSE is never empty storage/confirmed write. Packages retain SDKs until rebuilt. Qualify empty/populated and independent/reopened stores; snapshot watches are no journal.

Context menus validate hints/geometry/source/port/frame/handle/sequence. Artifact annotations are untrusted metadata, never permission/DOM/dispatch authority. Ordinary packages need no publisher trust/signature/registration; official/community is display only. The [market](plugin-market-consumption.md) owns identity/provenance. Exact inspection/consent/receipt/independent grants and upstream update eligibility remain mandatory.

# Boundaries

Never mutate opaque SQL/generations or mint tokens/grants. Legacy/wrong/drifted/tampered/future stores fail unchanged. Conversion/history/schedule/claim/restart/uncertainty stay upstream. Never retain a user session for scheduling or replay an unknown write. Platform/runtime signing, leases and containment remain separate from ordinary package admission.

# Evidence

Dependency/session tests verify coordination. Author-restart covers surviving children/same-draft restart. Creation-model acceptance requires canonical completion, actual plugin.author and installed surfaces through review/update/delete. Harnesses use isolated profiles/mock credentials, never user keychains; fixture evidence retains its carrier limits.
