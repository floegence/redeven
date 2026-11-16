---
type: Architecture Boundary
title: ReDevPlugin host integration boundary
tags: [architecture, dependencies, plugins, release]
lifecycle: contract
reviewed_at: "2026-11-10"
---
# Summary

Redeven consumes coordinated published ReDevPlugin Go/npm/Rust/machine artifacts. Product adapters never recreate upstream runtime, permissions or storage. Failed binding grants nothing or closes host channels; request panic releases admission and remains contained. Exact owner/current authority applies independently of cached identity or presentation.

# Contract

## Ownership

Upstream owns validation/hash/identity,registry/inspection,permissions/confirmation,tokens/assets,sandbox/bridge,settings/intents,execution/events,storage/network/secrets,IPC/WASM/supervision,quotas/revocation/control/release. Manifests/tests pin one release, no frontend downgrade. Bootstrap credentials are bounded before readiness. [Packages](redevplugin-package-lifecycle.md), [adapters](redevplugin-redeven-adapters.md), [storage](storage-ownership.md) and [workflows](automation-workflows.md) own their specific contracts; schedule/agent.work remains upstream, business admission/context canonical Flower remains product.

## Availability and network

Plugin failure stays local, preserving ordinary work. RUNTIME_UNAVAILABLE executes nothing; rejected writes report not_committed; unreadable inventory is not empty. Initialization budget10s, cancellation fences late results/closes integration, errors/panics unwind without hiding cancellation. Opaque incompatible state stays unchanged.

Released single-hop transports honor request-time explicit/system macOS proxy/PAC and OS DNS/VPN. Private/synthetic addresses alone do not deny. Upstream checks URL/redirect/origin/size/cancel/hash plus target/method/grant/revision/quota/revoke; address-bound rules still apply to literals/private prefixes/protocols. Granted HTTPS hostnames without prefix binding use released factory. Downloads grant no execution. Webv9 admission mounts upstream origins/handlers without interpreting declarations, DOM translation, package rewriting or ambient credentials.

## Runtime build and Web communication

[Build tooling](../operations/redevplugin-cross-build.md) prepares complete Rust/C/archiver/link chain, pinned Zig/probes/cache/cancel. Upstream owns one actor/job,fresh invocation,bounded compiled modules,finite fuel/signed deadlines. Cached manifests never replace permission checks; cold prep/warm timing differ. Pure Web uses sandbox without unused Worker forwarding. No Surface methods means no receiver polling; last receiver drains claimed calls/cancel before stopping. Separate opening/authority/resource/business traffic and distinct slot/frame/origin per container; zero receiver requests proves no overall latency/network claim. Qualify private resources/sibling closure/fresh authority through real SDK/routes.

## Authoring and execution

Platform owns config/manifest/bindings/build/test/package/doctor/watch/persistent previews/candidates/connections/dev runtime. Host owns intent/placement/review/install/release proof; version-derived skills call CLI,authoring grants nothing. WorkspaceStore/Environment retain opaque workspace/artifact/inspection/request/instance references. Upstream owns initialization/reports/preview stores/exact inspection/durable committed|unknown|not_committed. Failed status is not absence/new install permission. Preview/formal grants are independent; draft deletion preserves installed plugins.

Resolve cwd from current owner-bound SourceScope,never retained path. Recovery retains exact request/source; missing source yields PLUGIN_WORKSPACE_UNAVAILABLE before admission,without fallback/widening. Flower approval still applies. Accepted source reads/builds use user/environment/live policy/caps independent of browser channel,without minting Host session. Preview/install need fresh channel; disconnected builds retain artifacts for review. Author locks are atomically close-on-exec so surviving children cannot retain them; never delete state/bypass locks. Preview refresh preserves selection/JSON/singleflight; unknown effects need review. Relative tools use source cwd/published CLI.

Published direct Surface KV/SQLite/files/settings need no Worker. Dedicated-origin binary/WS handshakes bind session ceilings/scope/grants/quotas/revocation. Conflict/unknown never replay; coalesced watches are no log. Private-file migrations/snapshots stay upstream/opaque. Parent query/event/cancel binds exact gateway/plugin scope through authenticated handlers; malformed/stale/plugin-origin cannot widen to management. Read-only ceilings precede effects; compiled SQL excludes host paths/bounds values/complexity/concurrency. Released SDK validates storage-list metadata/counters; INVALID_RESPONSE is never empty/confirmed write. Packages retain bundled SDK until rebuild. Qualification lists empty/populated stores,writes and rereads independent/reopened surfaces.

Immutable artifact/hash history (3.25.1 lower/same-version local builds) restores platform data generation. Product owns follow-latest/pinning/close deferral; external installation keeps release-version/exact-byte rules.

## Visual review and distribution

Upstream opt-in context menus validate hints/normalized geometry/source/port/frame/handle/sequence. Product annotations bind artifact/comments/Flower; metadata is untrusted,not permission/parent DOM/dispatcher. Ordinary packages require no publisher trust/signature/registration/manual admission. Official/community is display only; [market](plugin-market-consumption.md) owns derived GitHub slug identity and provenance. Every source still needs exact inspection/consent/receipt/independent permission. Updates use authenticated sessions/upstream eligibility,no parallel state machine. Signed platform releases/runtime leases stay separate.

# Boundaries

Never mutate opaque SQL/generations or mint tokens/grants. Legacy/wrong/drifted/tampered/future roots fail unchanged. Conversion/history/schedule/claim/restart/uncertainty remain upstream; no retained user session for scheduling or replayed unknown write.

# Evidence

Dependency pins and session/dependency_contract_test.go verify coordination. check-plugin-author-restart.mjs qualifies surviving child/same-draft restart. check_plugin_creation_model.mjs qualifies actual model/composer/context,comment/history/apply/install/restart/update/delete with live installed surface; canonical completion and used plugin.author are mandatory. Harness owns isolated profile/mock credentials; prompts cannot launch extra browsers/access keychain. Go fixtures retain narrower carrier boundaries; Git retains run inventories.
