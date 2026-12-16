---
type: Architecture Boundary
title: ReDevPlugin host integration boundary
tags: [architecture, dependencies, plugins, release]
lifecycle: contract
reviewed_at: "2026-12-13"
---
# Summary

Use coordinated published ReDevPlugin Go/npm/Rust/machine artifacts. Failed binding grants nothing. Contain panics and release admission. Product adapters verify current owner authority independently of cached identity and presentation. Upstream stores stay opaque.

# Contract

## Ownership and availability

ReDevPlugin owns identity, [packages](redevplugin-package-lifecycle.md), registry, grants, confirmation, leases, sandbox, [storage](storage-ownership.md), networking, execution and revocation. Bound bootstrap credentials before readiness. [Adapters](redevplugin-redeven-adapters.md), [workflows](automation-workflows.md) and [plugin Flower](../ai/flower-plugin-conversations.md) bind product context and admission to upstream intervals, agent.work and agent.conversation.

Limit initialization to 10s. Unwind failures, preserve cancellation, close integration and fence late results. Plugin outage leaves ordinary work available. `RUNTIME_UNAVAILABLE` blocks execution. Report rejected writes as not_committed and unreadable inventory as unavailable.

Released transports honor proxy/PAC, OS DNS/VPN and explicit bindings. Check even private destinations against grants, redirects, origins, bytes/hash, quotas, revision and revocation. Require manifest v10 with `app.app_id` even for historical packages. Inventory, recovery and execution share runnable-record validation. Deleted records retain only revocation/data ownership. Mount published origins/handlers without rewriting packages, ambient credentials or execution on download.

## Runtime and authoring

Use versioned author references and method examples. Expose one current authorization snapshot and registered adapters without duplicating grants or reading private DBs. Inspection cannot execute or establish readiness. Development Host isolates resources without installed grants. Commit choices atomically at install.

[Build tooling](../operations/redevplugin-cross-build.md) owns compiler/probes/cache. Upstream owns invocations, modules/fuel and signed deadlines. Pure Web needs no Worker. Poll only used methods. Last receiver drains calls/cancellation. Separate slot/frame/origin and authority/resource/business traffic. Silence gives no latency bound.

[Package lifecycle](redevplugin-package-lifecycle.md) owns receipts. Preserve opaque workspace/artifact/request/instance IDs. Use published CLI with explicit cwd/source, defaulting to thread scratch. Resolve projects from current SourceScope or fail `PLUGIN_WORKSPACE_UNAVAILABLE` before admission. Enforce approvals and atomic close-on-exec author locks. Accepted builds/reads survive disconnect for their owner. Preview/install require fresh channel. Refresh retains drafts/selection. Reconcile uncertainty, never infer absence from failure. Draft deletion preserves installs.

## Web resources and review

Honor SDK storage/settings lifetimes, read-only and SQL limits. Bind binary/WS and parent query/event/cancel to exact gateway/scope/session, grants and quotas. Block malformed, stale or plugin-origin management. `INVALID_RESPONSE` proves neither empty data nor success. Rebuild to change SDK. Qualify independent and reopened stores. Watches lack journal guarantees.

Check menu/selection source, port, frame, handle, sequence, geometry and mode revision. Upstream intercepts input and owns inspection cursor. Redeven draws annotations without granting authority. Ordinary packages need no registration/signature. [Market](plugin-market-consumption.md) supplies provenance only.

## Frozen visual comments

[AppCreationWorkspace](../../internal/envapp/ui_src/src/ui/apps/AppCreationWorkspace.tsx) retains one PNG and ≤20 ordered regions grouped by description. Element clicks alone retain bounded historical DOM hints in normalized preview coordinates. Drag or geometry edits keep pixels only. Mark original pixels. Exclude chrome, overlays and exiting menus. Stale frame/viewport or capture failure preserves the screenshot.

Floe displays and exports identical blue/white outlines and numbers. Schema 3 requires complete comments, groups, both images, artifact/generation/version, dimensions and hashes. IndexedDB, bounded restart and schema 1/2 migration preserve bytes, selections, text, IDs and hints. [Visual comments](../ui/plugin-visual-comments.md) owns gestures, explicit exit, quiet restore and geometry. [Plugin Flower](../ai/flower-plugin-conversations.md) owns preview routing and authority.

# Boundaries

Never edit opaque SQL/generations or mint tokens/grants. Reject legacy, wrong, drifted, tampered or future stores unchanged. Upstream owns job history and recovery. Adapters may submit Automation work without retaining user sessions or replaying unknown writes. Separate platform/runtime signing, leases and containment from package admission.

# Evidence

Dependency/session tests check coordination. Author-restart checks surviving children and same-draft restart. Model acceptance requires canonical completion, real `app.author` and installed review/update/delete. [Comment qualification](../../scripts/check_plugin_comment_interaction.mjs) checks entry, DOM hover geometry, selection, recovery and quiet restore with trusted input, published Host and dedicated iframe. App, session and screenshot carrier are fixtures. Qualify native capture separately. Use isolated profiles/mock credentials, never user keychains.
