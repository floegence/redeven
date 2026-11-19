---
type: Storage Contract
title: Product storage placement and lifecycle
tags: [storage, desktop, plugins, skills, recovery]
lifecycle: contract
reviewed_at: "2026-11-17"
---
# Summary

Redeven allocates feature roots; published upstream owners retain opaque formats. Inspection publishes completed location measurements separately from OS disk capacity. Environment, Desktop and external projects have distinct backup ownership. Relocation is explicit and offline with verified recovery; inspection grants neither deletion nor backup-success authority.

# Contract

`StateRoot` resolves from explicit input, `REDEVEN_STATE_ROOT`, then `~/.redeven`; StateDir is local-environment. Desktop credentials/preferences use Electron userData, registrations use StateRoot/catalog, Gateway resolves its dedicated override before StateRoot/gateways/default/state through one CLI/server/client helper; Center requires its explicit root. Environment backups exclude Desktop/external projects.

ReDevPlugin owns opaque apps/plugins/platform control/data/assets/adapters/author workspaces, migrations, SQL and recovery. Retired root files block admission unchanged. Product drafts use apps/plugin-creation; market snapshots/market-adoptions outbox use apps/plugins outside platform. Agent Plugins use ai/agent-plugins.

Managed skills use apps/skills/{packages,state.json,sources.json}; explicit .agents/skills remains shared. Reject symlink/non-directory ancestors and metadata. Disabled/source decisions follow files; retired metadata blocks Flower. No HOME fallback imports other environments.

Browser unpacked extensions intentionally use a visible Home installation folder (or Snap confinement root) for user installation; Native Messaging manifests follow the browser OS contract. These are reported external registrations, not thread working files. Desktop caches use REDEVEN_DESKTOP_CACHE_ROOT or StateRoot/cache/desktop; userData is never disposable. Retain old caches; original owners reacquire/verify/evict. Config atomically holds settings, identity, binding/outbox and one-shot controls; secrets.json holds credentials. Neither is portable preferences: sanitize exports.

Automation opens product workflows.sqlite and upstream schedules.sqlite under apps/automation before admission; [workflows](automation-workflows.md) owns migration. Templates have no instance/data path; inspect actual service bindings. New services use instances/<service-id>/workspace; Host roots additionally use {install,data,logs}. Catalog defaults stay empty until read-only installation review allocates the service ID. The admitted record plus .service-owner marker identifies the workspace. Only pending installation may initialize it; a missing ready directory or symlink replacement fails. Owner-specific rooted deletion retains the generic protected-StateDir guard and checks other service references. Explicit external workspaces remain user project bindings. Runtime accepts only per-instance Host data roots; the registry can validate old family bindings solely as relocation input.

Terminal constructors require an explicit absolute cache directory; no Home, OS cache or temporary-directory default remains. Shell initialization is injected through published Floeterm configuration at cache/terminal/shell-init. Runtime stdout/stderr survive Desktop under diagnostics/desktop-runtime/launch-*; temporary startup handshake files remain separate. Installer defaults to StateRoot/bin, with explicit installation choices taking precedence. Ripgrep packages live below that installation. Flower adds a CLI directory to PATH only from explicit REDEVEN_CLI_PATH; it never guesses a Home installation. Retained log directories are optional diagnostic data; this inventory does not grant a cleanup action.

`storagecontract` declares Environment placements for constructors and inventory; feature owners retain formats and lifecycle. Every Flower profile uses task-files/<ThreadID>/scratch, including Tessiven, plugin creation and automation; project/source/author workspaces remain explicit targets. Ordinary stdio MCP uses ai/mcp/servers/<MCPID>/work or an explicit authorized external directory. See [MCP](../ai/mcp-runtime.md). Neither placement contract provides an OS sandbox.

## Storage inspection

The admin/no-store endpoint returns an immediate memory snapshot. First authorized read starts one cancellable scan; reads/refresh=1 share it. Five-minute freshness permits stale measurements during refresh. Hiding stops UI reads/polling; the shared scan finishes for later reads. Shutdown cancels/joins; replacement listeners reset. Canceled requests publish nothing. No startup traversal, durable cache or upstream database reads.

Complete locations without time/entry cutoffs, batching metadata relative to opened directories. Never traverse links: nested links count own bytes/files; linked roots/ancestors are unavailable. Read errors suppress location measurements. Pending/missing/unavailable are distinct. Completion is observation, not a transaction or physical allocation.

The overview scan yields counts, time and twelve largest immediate children plus remainder totals. Expanding those statistics never scans. No global Environment total is inferred; OS counters independently report disk capacity including unrelated content.

Flower groups ai, computer/keyframes images and task-files without moving data. Each declared location excludes nested locations with separate ownership from its bytes, counts and breakdown; computer therefore excludes keyframes, which is scanned once as flower_media. Missing media contributes zero; unreadable or pending media suppresses the Flower aggregate without blocking completed browser statistics. Detail shows each component's size, actual path and lifecycle help. Explicit task-file reads measure twenty directories per lexical cursor page with bounded names. Scoped canonical summaries supply titles/cleanup availability without history reads. Unavailable/deleted/foreign threads have no action. Copyable IDs are secondary. Exact-thread links preserve Tessiven ownership, bindings and drafts in the current window. Failed paging retains rows; refresh retains loaded coverage.

Settings separates Environment data, device/shared data and bound locations. Device inventory excludes the Environment tree even with nested custom placement. Access identity, auth database/key/SQLite companions, TLS, web entry, containers and Gateway binding data participate in Environment accounting. Related paths are shown together. Every entry names its backup scope.

Bound locations read canonical owner records: automation drafts, publications and retained runs use owner-filtered SQL pages of 50 records; managed-service workspace references use bounded registry pages; MCP and managed skill catalogs and browser installation/registration owners report their references. Desktop provides its local userData/cache locations through its authenticated shell bridge, separately from the remote Environment. Installation reporting uses the executing binary's observed location. No Home scan, second durable path registry or external-directory traversal occurs. Bound references never add bytes to Environment/device measurements; shared paths can have multiple owners. Missing owners fail visibly. Hidden/access/scope changes fence pending replies and clear sensitive bindings. Feature navigation, including automation and MCP, preserves the owning management flow.

Settings shows disk capacity, then locations. Only complete measurements have numbers/bars. Scans/details retain order/focus; rows expand statistics and Open navigates. Failed reads retain results with Retry; scope/access loss clears data and hiding fences replies. Localized help explains owners, lifecycle, measurements, children and cleanup limits on hover/focus/tap; Escape dismisses help only. Unknown names imply no cleanup authority. keyframes retains Flower images until canonical references permit collection.

Explicit cleanup is administrator/RWX authorized and belongs to each live owner. Task-file cleanup reuses canonical activity/queue/input/process admission and excludes history, attachments and projects; active shell downloads disable it. Managed-browser cleanup accepts known profile IDs only, holds connection admission plus the process owner lock, and rejects running/unresolved processes. Only declared Chromium web/code/GPU/shader caches are removable; retain cookies, login state, history, site data, downloads, helpers, packages and referenced media. Source-icon cleanup coordinates reads/fetches and clears disk plus memory through its owner. Rooted traversal rejects symlinks/special files and preserves cache roots. Never accept client paths or infer retry safety. Show explicit scope confirmation, confirmed removal counts or uncertainty, then re-inspect. Partial cleanup invalidates the overview even during an older scan. No generic deletion API exists.

Plugin Center and Flower diagnostics remain independent; retired snapshots have no obsolete restore link. Opaque stores never route to a generic editor.

# Pre-release relocation

`scripts/relocate_environment_storage.py --state-dir <absolute> [--apply]` is the combined offline entry: preflight platform/skills, automation and service-data owners before applying their resumable migrations. Stop the selected Environment and affected services first. Each owner keeps its own admission fence and exact data verification. Explicit skills-source and plugin-thread binding repair retain their existing ownership requirements. Normal startup uses only current directories; migration readers are not alternate runtime layouts.

`scripts/relocate_service_data.py` moves each uniquely owned families/<family>/data tree to instances/<service>/data, then updates only the product binding and digest. Require stopped desired/observed state, no live or ambiguous process, settled operations, disjoint targets and ordinary unique files. A journal fences service startup across rename/database interruption; restart verifies bytes before completing. User workspaces, release receipts and opaque application files remain intact.

`scripts/relocate_prerelease_storage.py --state-dir <absolute> [--skills-source <absolute>]` previews moves; --apply requires the stopped Runtime lease. Conflicts, special files, changed fingerprints or unsupported links fail unchanged. Only confined relative author-workspace links survive: validate every component/chain without following, hash targets opaquely and rename entries. Reject absolute/escaping/missing/cyclic links and links in other plugin/shared-skills trees.

Move SQLite/sidecars opaquely; orphan sidecars fail. Explicit shared-skills copies retain originals; rewrite only product path metadata. The journal binds original bytes, source fingerprints and selected lexical/canonical prefix; external scope remains separate and source arguments must match. Fence admission until verified completion; interrupted moves/publication resume. Preserve interrupted copy stages: inspect, move outside the Environment without deletion, rerun/revalidate. Never invoke at startup; retain the guard while relocation is pending.

`scripts/repair_prerelease_plugin_threads.py --state-dir <absolute> --bindings <json>` previews one-time post-relocation repair. Export bindings through the released owner API. Apply locks Runtime/author, verifies exact host DB kinds/versions and atomically updates matching directories only. Unknown state, unrelated paths or missing bindings fail unchanged; repeat is a no-op. Preserve frozen launches, other settings and upstream stores. Never invoke at startup.

## Automation run relocation

New automation runs use apps/automation/runs under the selected Environment, not Home/project defaults. Storage inspection accounts this location once and its Open action routes to Automation; external project/export files remain separately owned.

`scripts/relocate_automation_workspaces.py --state-dir <absolute>` previews exact retained run directories; --apply requires stopped Runtime/automation owner locks. All runs/attempts must be terminal. Verify identity markers, ordinary unique files, nonlinked paths and disjoint roots; unknown database formats, changed sources and conflicting targets stop unchanged. The durable apps/automation/workspace-relocation.json journal fences Store startup until complete. Copy/flush/verify before publishing files and exact product run/attempt paths; preserve original definition/result/history bytes. previous_directory maps immutable historical evidence to the current run files; it never opens the old directory or redirects writes. Runtime rejects external run roots at startup and file access until relocation finishes. Retain revisions of frozen effects; advance run/context revisions for changed location metadata. Cleanup verifies surviving source entries against the original inventory and never removes parents or siblings; interrupted copy/publication/cleanup resumes under the same locks. No startup relocation, generic cleanup or upstream store editing. Completed journals remain audit evidence.

An Environment moved as a whole can retain old absolute run paths even after successful relocation. While stopped, preview `scripts/relocate_automation_workspaces.py --state-dir <current> --rebind-from-state-dir <previous>` and apply explicitly with `--apply`. Rebind only identity-verified run trees already present at the matching managed destination. Atomically update run and attempt paths and advance revisions; keep the original relocation journal, old paths as read-only evidence aliases, and all workspace files unchanged. Do not access the previous Environment or rewrite unrelated persisted paths. Start normally after rebinding.

## Upstream format boundary

Published Floret owns its domain/logical migration fences. Consume published GOWORK=off; no schema edits/downgrades. Compatible builds open retained history before readiness; old readers report too-new, not corrupt. Cache deletion cannot fix formats.

## Development startup

`dev_desktop.sh` checks placement before stop/build; blocked profiles get the exact REDEVEN_STATE_ROOT recovery command. Explicit --relocate-storage previews the combined migration, stops, applies and verifies the selected profile; reject --no-stop/--stop-only. Normal launch never relocates. Preview failure preserves running profiles; apply revalidates owner locks, links, targets and opaque state without bypass.

# Boundaries

Flower recovery covers only its declared conversation/read-state/upload/media collection. Plugins, skills, task files, user projects and Desktop state are excluded. Existing owner-specific cleanup and recovery remain authoritative.

# Evidence

Storage/AI/appserver/cachecleanup tests cover accounting, pagination, scoped titles, owner locks, retained data, links, cancellation, permissions and invalidation. Storage/Settings/Tessiven browser tests cover navigation, retained bindings/drafts, cleanup, paging, focus, scopes, responsive layouts, locales, themes and accessibility. Relocation/repair checks protect offline identity/atomicity.

The 20,000-file macOS arm64 benchmark (three iterations, 2026-11-16) measured 1.555s before and 64.8ms after; this fixture does not guarantee universal latency.
