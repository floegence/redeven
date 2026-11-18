---
type: Architecture Boundary
title: ReDevPlugin host integration boundary
tags: [architecture, dependencies, plugins, release]
lifecycle: contract
reviewed_at: "2026-11-17"
---
# Summary

Redeven consumes coordinated published ReDevPlugin Go/npm/Rust/machine artifacts. Product adapters never recreate upstream identity, runtime, permissions or storage. Failed binding grants nothing; panics release admission and stay contained. Cached identity/presentation cannot replace current owner authority.

# Contract

## Ownership and availability

Upstream owns package/hash validation, registry/inspection, permissions/confirmation, tokens/assets, sandbox/bridge, settings/intents, execution/events, storage/network/secrets, IPC/WASM/supervision, quotas/revocation and releases. Pin one release across manifests/tests, without frontend downgrade. Bound bootstrap credentials before readiness. [Packages](redevplugin-package-lifecycle.md), [adapters](redevplugin-redeven-adapters.md), [storage](storage-ownership.md), [workflows](automation-workflows.md) and [plugin Flower](../ai/flower-plugin-conversations.md) own their domain contracts. schedule/agent.work/agent.conversation protocols remain upstream; canonical Flower and business admission/context remain product.

Plugin failure preserves ordinary work. RUNTIME_UNAVAILABLE executes nothing; rejected writes report not_committed; unreadable inventory is not empty. Initialization has a 10s budget. Cancellation fences late results/closes integration; failure unwinds without hiding cancellation. Incompatible opaque state stays unchanged.

Released transports honor request-time proxy/PAC and OS DNS/VPN; private/synthetic addresses alone do not deny. Upstream enforces destination/redirect/origin, byte/hash/cancel limits and current method/grant/revision/quota/revoke. Explicit address bindings remain; granted HTTPS without them uses the released factory. Downloads grant no execution. Web v9 mounts published origins/handlers without reinterpretation, DOM translation, package rewriting or ambient credentials.

## Runtime and authoring

ReDevPlugin owns versioned author references, contract-derived method examples
and canonical capability inspection. Redeven exposes those released APIs through
owned creation tools and trusted preview UI; product notes/settings navigation
remain host policy. Inspection reads one current authorization snapshot and the
registered adapters; it is neither invocation authority nor business readiness.
Do not reconstruct it from private platform databases or duplicate permission
evaluation in the host. Preview and installed instances retain independent grants.
Trusted installation review passes the user's selected permissions to the released
atomic installation API; the host must not issue a second grant after installation.

[Build tooling](../operations/redevplugin-cross-build.md) owns the pinned Rust/C/link toolchain, probes/cache/cancellation. Upstream owns actors, fresh invocation, bounded modules/fuel and signed deadlines. Distinguish cold preparation from warm timing. Pure Web needs no Worker forwarding; unused Surface methods cause no polling, and the last receiver drains calls/cancellation. Slots/frames/origins and opening/authority/resource/business traffic remain separate. Receiver silence is no overall latency evidence.

[Package lifecycle](redevplugin-package-lifecycle.md) owns authoring/inspection/receipts. Generated Skills call the published CLI and grant nothing. Retain opaque workspace/artifact/inspection/request/instance references. Failed status is not absence or permission to install again; preview/formal grants are independent and draft deletion preserves installed plugins.

Resolve the explicit source project from current owner-bound SourceScope, never a retained path. Default cwd is the thread-owned scratch directory. Missing source fails PLUGIN_WORKSPACE_UNAVAILABLE before admission without widening. Flower approval applies. Accepted reads/builds retain user/environment/live authority without minting sessions; preview/install need fresh channels. Disconnected artifacts remain reviewable. Author locks are atomically close-on-exec; never bypass locks/delete state. Preserve refresh selection/JSON/singleflight; review unknown effects. Source tools use explicit source paths or command cwd and the published CLI. Artifact history/placement policies cannot weaken external version/exact-byte rules.

## Web resources and review

Direct Surface storage/settings use published SDK/resource lifetimes. Binary/WS and parent query/event/cancel bind exact gateway/scope/session ceilings/grants/quotas/revocation; malformed/stale/plugin-origin cannot reach management. Enforce read-only ceilings before effects and SQL path/value/complexity/concurrency limits. INVALID_RESPONSE is never empty storage/confirmed write. Packages retain SDKs until rebuilt. Qualify empty/populated and independent/reopened stores; snapshot watches are no journal.

Context menus and opt-in visual selection validate hints/geometry/source/port/frame/handle/sequence; mode revisions reject late events. Upstream intercepts inspection input before plugin actions and temporarily owns its arrow cursor, restoring application cursors when inspection ends. Redeven presents live element outlines and labels; clicks retain bounded historical DOM hints, drags remain image-only. Artifact annotations are untrusted metadata, never permission/DOM/dispatch authority. Ordinary packages need no publisher trust/signature/registration; official/community is display only. The [market](plugin-market-consumption.md) owns identity/provenance. Exact inspection/consent/receipt/independent grants and upstream update eligibility remain mandatory.

## Frozen visual comments

[PluginCreationWorkspace](../../internal/envapp/ui_src/src/ui/plugins/PluginCreationWorkspace.tsx) owns one original PNG and up to 20 ordered regions grouped into comments. Each comment has one description for all of its regions; element selection alone retains DOM hints on that region, dropped when its geometry is edited. Further frozen selections extend the current comment; explicit New comment creates another description. Overlaps remain selectable without recapture. Retake/upload is available for a single region and retains text while replacing geometry/hints. Closing the comment window, Discard and Escape share one exit: restore plugin input and clear screenshot, comments and structural history. Pending captures are aborted and late results rejected. Accepted submission also clears review state. Review defers automatic preview replacement.

[Plugin Flower conversations](../ai/flower-plugin-conversations.md) also work in author previews through the released environment configuration. Redeven routes each native callback to the exact preview Host and keeps its permissions, lifecycle and conversation membership independent of installed copies.

[Plugin visual comments](../ui/plugin-visual-comments.md) owns explicit mode entry, recovery controls, quiet draft restoration and stable preview geometry.

Floe owns numbered rendering and PNG export, using identical fine blue/white outlines and compact badges on screen and in the exported attachment. Send one annotated image, its original and matching schema-3 comments containing arrays of numbered regions, with artifact/generation/version, dimensions, coordinate systems and hashes. DOM bounds are normalized preview coordinates; annotations are original-image pixels. Incomplete comments cannot submit. IndexedDB and bounded Desktop restart transfer retain exact bytes and selections. Released schema-1 single comments and schema-2 independent comment collections migrate to schema-3 grouped regions without changing image bytes, descriptions, identities or DOM hints. Stale frames, changed viewports and failed/cancelled captures cannot replace retained screenshots. Screenshot capture excludes comment chrome, selection overlays and exiting menus, including their CSS transitions.

# Boundaries

Never mutate opaque SQL/generations or mint tokens/grants. Legacy/wrong/drifted/tampered/future stores fail unchanged. Conversion/history/schedule/claim/restart/uncertainty stay upstream. Never retain a user session for scheduling or replay an unknown write. Platform/runtime signing, leases and containment remain separate from ordinary package admission.

# Evidence

Dependency/session tests verify coordination. Author-restart covers surviving children/same-draft restart. Creation-model acceptance requires canonical completion, actual plugin.author and installed surfaces through review/update/delete. [Comment interaction qualification](../../scripts/check_plugin_comment_interaction.mjs) uses the published Host and real dedicated-origin iframe with trusted pointer input to verify entry, DOM hover geometry, selection, recovery and quiet draft restoration; its application, session and screenshot carrier are fixtures. Native compositor capture is qualified separately. Harnesses use isolated profiles/mock credentials, never user keychains; fixture evidence retains its carrier limits.
