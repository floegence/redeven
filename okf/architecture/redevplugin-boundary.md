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

ReDevPlugin owns identity, [packages](redevplugin-package-lifecycle.md), registry, grants, confirmation, leases, sandbox, [storage](storage-ownership.md), networking, execution and revocation. Bound bootstrap credentials before readiness. [Adapters](redevplugin-redeven-adapters.md), [workflows](automation-workflows.md) and [plugin Redi](../ai/flower-plugin-conversations.md) bind product admission to intervals, agent.work and agent.conversation.

Initialize within 10s. On failure unwind, honor cancellation, close and fence late results. Keep ordinary work available. `RUNTIME_UNAVAILABLE` blocks execution. Report rejected writes as not_committed and unreadable inventory as unavailable.

Honor proxy/PAC, OS DNS/VPN and explicit bindings. Check grants, redirects, origins, bytes/hash, quotas, revision and revocation even for private destinations. Require manifest v10 and `app.app_id` across historical inventory, recovery and execution. Retain deleted records only for revocation/data ownership. Mount published origins/handlers without rewrites, ambient credentials or execution on download.

## Runtime and authoring

Use versioned author references and examples. Expose current authorization and adapters without copying grants or opening private stores. Inspection cannot run code or attest readiness. Isolate development from installed grants. Commit install choices atomically.

[Build tooling](../operations/redevplugin-cross-build.md) owns compiler/probes/cache. Upstream owns invocation, modules/fuel and signed deadlines. Pure Web needs no Worker. Poll used methods only. Last receiver drains calls/cancellation. Separate slot/frame/origin and authority/resource/business traffic. Silence implies no latency bound.

[Package lifecycle](redevplugin-package-lifecycle.md) owns receipts. Preserve opaque workspace/artifact/request/instance IDs. Give published CLI explicit cwd/source, default thread scratch. Resolve current SourceScope or fail `PLUGIN_WORKSPACE_UNAVAILABLE` before admission. Require approvals and atomic close-on-exec author locks. Owned builds/reads survive disconnect. Preview/install need fresh channels. Refresh preserves drafts/selection. Reconcile uncertain outcomes without assuming absence. Draft deletion preserves installs.

## Web resources and review

Respect SDK storage/settings lifetimes, read-only and SQL limits. Bind binary/WS and parent query/event/cancel to gateway/scope/session, grants and quotas. Reject malformed, stale or plugin-origin management. `INVALID_RESPONSE` proves neither emptiness nor success. Rebuild for SDK changes. Qualify independent/reopened stores. Watches lack journal guarantees.

Validate menu/selection source, port, frame, handle, sequence, geometry and mode revision. Upstream owns input and cursor. Annotations grant nothing. Ordinary packages need no registration/signature. [Market](plugin-market-consumption.md) supplies provenance only.

## Frozen visual comments

[AppCreationWorkspace](../../internal/envapp/ui_src/src/ui/apps/AppCreationWorkspace.tsx) keeps one PNG and ≤20 ordered regions grouped by description. Only element clicks retain bounded historical DOM hints in normalized preview coordinates. Drag/edit keeps pixels only. Mark originals excluding chrome, overlays and exiting menus. Preserve screenshot on stale frame/viewport or failed capture.

Floe renders and exports identical blue/white outlines and numbers. Schema 3 requires complete comments, groups, both images, artifact/generation/version, dimensions and hashes. IndexedDB restart and schema 1/2 migration preserve bytes, selections, text, IDs and hints. [Visual comments](../ui/plugin-visual-comments.md) owns gestures, exit, restore and geometry. [Plugin Redi](../ai/flower-plugin-conversations.md) owns routing and authority.

# Boundaries

Reject incompatible, drifted or tampered stores unchanged. Never edit opaque SQL/generations or mint tokens/grants. Upstream owns job history and recovery. Submit Automation without retaining sessions or replaying uncertainty. Separate platform/runtime signing, leases and containment from admission.

# Evidence

Dependency/session tests check coordination. Author-restart checks children and same-draft restart. Model acceptance requires canonical completion, real `app.author` and installed review/update/delete. [Comment qualification](../../scripts/check_plugin_comment_interaction.mjs) checks entry, DOM hover, selection and quiet recovery via trusted input, published Host and dedicated iframe with fixture App, session and screenshot carrier. Qualify native capture separately. Isolate profiles and mock credentials without user keychains.
