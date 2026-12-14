---
type: Architecture Boundary
title: ReDevPlugin host integration boundary
tags: [architecture, dependencies, plugins, release]
lifecycle: contract
reviewed_at: "2026-12-13"
---
# Summary

Redeven consumes coordinated published ReDevPlugin Go/npm/Rust/machine artifacts. Product adapters never recreate upstream identity, runtime, permissions or storage. Failed binding grants nothing; panics release admission and stay contained. Cached identity/presentation cannot replace current owner authority.

# Contract

## Ownership and availability

ReDevPlugin owns package identity/inspection, registry, grants, confirmation, leases, sandbox, storage, networking, execution and revocation. Pin coordinated artifacts; bound bootstrap credentials before readiness. See [packages](redevplugin-package-lifecycle.md), [adapters](redevplugin-redeven-adapters.md), [storage](storage-ownership.md), [workflows](automation-workflows.md) and [plugin Flower](../ai/flower-plugin-conversations.md). Plugin interval jobs, agent.work and agent.conversation protocols are upstream; business context/admission and canonical Flower integration are not.

Bound initialization to 10s. Cancel fences late results and closes integration; unwind failure without hiding cancellation. `RUNTIME_UNAVAILABLE` executes nothing; rejected writes report not_committed, unreadable inventory is not empty. Incompatible opaque stores stay unchanged. Plugin failure never blocks ordinary work.

Use released transports with current proxy/PAC and OS DNS/VPN. Private address alone is not denial; enforce granted destinations, redirects, origins, bytes/hash, quota, revision and revoke. Preserve explicit address bindings. Active and historical packages require manifest v10 and `app.app_id`. Inventory, recovery and execution share upstream runnable-record validation. Deleted records retain revocation and data ownership, never execution. Mount published origins/handlers without package rewriting, ambient credentials or execution via download.

## Runtime and authoring

Use version-bound author references and method examples. Host tools expose inspection of one current authorization snapshot and registered adapters, never private DB reconstruction or duplicate grant logic. Inspection neither invokes nor proves business readiness. Development Host owns isolated resources without installed grants. Install selected permissions atomically in the released API, never by a second grant.

[Build tooling](../operations/redevplugin-cross-build.md) owns compiler/probes/cache; upstream owns fresh invocations, modules/fuel and signed deadlines. Pure Web need not forward to a Worker. No polling for unused methods; last receiver drains calls/cancellation. Keep slot/frame/origin and authority/resource/business traffic distinct. Silence proves no latency bound.

[Package lifecycle](redevplugin-package-lifecycle.md) owns inspected receipts. Keep opaque workspace/artifact/request/instance identities. Resolve explicit project from current SourceScope, never cached path. Default cwd is thread scratch; missing source fails `PLUGIN_WORKSPACE_UNAVAILABLE` before admission without widening. Normal approval applies. Accepted builds/reads remain owner-bound after disconnect; fresh channel for preview/install. Use published CLI with explicit cwd/source. Author locks are atomically close-on-exec; never bypass them. Keep drafts/selection across refresh. Failed status is not absence; reconcile uncertain effects. Draft deletion never removes installation.

## Web resources and review

Use SDK lifetimes for direct storage/settings. Bind binary/WS and parent query/event/cancel to exact gateway/scope/session, grants and quotas. Enforce read-only and SQL limits before effects. Malformed, stale or plugin-origin messages cannot reach management. `INVALID_RESPONSE` is neither empty storage nor confirmed write. Old packages retain SDK until rebuilt. Qualify reopened and independent stores; watches aren't journals.

Validate menu/selection source, port, frame, handle, sequence, geometry and mode revision. Upstream intercepts inspection input and temporarily owns cursor; Redeven draws outlines/labels. Click may retain bounded historical DOM hint; drag is image-only. Annotations grant nothing. Ordinary packages need no publisher registration/signature. [Market](plugin-market-consumption.md) owns provenance, not permissions or update authority.

## Frozen visual comments

[AppCreationWorkspace](../../internal/envapp/ui_src/src/ui/apps/AppCreationWorkspace.tsx) retains one original PNG and at most 20 ordered regions grouped by description. Only element selection retains bounded DOM hints; geometry edits drop them. DOM bounds use normalized preview coordinates; marks use original pixels. Capture excludes comment chrome, overlays and exiting menus. Stale frame/viewport or failed capture cannot replace a retained screenshot.

Floe renders and exports the same blue/white outlines and numbered badges. Schema 3 sends grouped regions, original and annotated images, artifact/generation/version, dimensions and hashes. Incomplete comments cannot submit. IndexedDB and bounded restart transfer retain exact bytes and selections; migrate released schemas 1/2 without changing images, descriptions, identities or DOM hints. [Visual comments](../ui/plugin-visual-comments.md) owns gestures, explicit exit, quiet restore and geometry. [Plugin Flower](../ai/flower-plugin-conversations.md) owns exact preview Host routing and independent authority.

# Boundaries

Never mutate opaque SQL/generations or mint tokens/grants. Legacy/wrong/drifted/tampered/future stores fail unchanged. Plugin job history, recovery and execution uncertainty stay upstream. The plugin adapter may submit work to the independent Automation service. Never retain a user session for scheduling or replay an unknown write. Platform/runtime signing, leases and containment remain separate from ordinary package admission.

# Evidence

Dependency/session tests verify coordination. Author-restart covers surviving children/same-draft restart. Creation-model acceptance requires canonical completion, actual `app.author` and installed surfaces through review/update/delete. [Comment interaction qualification](../../scripts/check_plugin_comment_interaction.mjs) uses the published Host and real dedicated-origin iframe with trusted pointer input to verify entry, DOM hover geometry, selection, recovery and quiet draft restoration; its application, session and screenshot carrier are fixtures. Native compositor capture is qualified separately. Harnesses use isolated profiles/mock credentials, never user keychains; fixture evidence retains its carrier limits.
