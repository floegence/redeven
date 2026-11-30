---
type: Storage Contract
title: Product storage placement and lifecycle
tags: [storage, desktop, plugins, skills, recovery]
lifecycle: contract
reviewed_at: "2026-11-30"
---
# Summary

Redeven allocates feature roots; published upstream owners retain opaque formats. Inspection publishes completed location measurements separately from OS disk capacity. Environment, Desktop and external projects have distinct backup ownership. Relocation is explicit and offline with verified recovery; inspection grants neither deletion nor backup-success authority.

# Contract

Resolve `StateRoot` from explicit input, `REDEVEN_STATE_ROOT`, then `~/.redeven`; `StateDir = StateRoot/local-environment`. Device registrations live in `StateRoot/catalog`; Gateway override precedes `StateRoot/gateways/default/state`. Center needs an explicit root. Electron userData owns credentials/preferences; only the cache owner can reacquire/evict `REDEVEN_DESKTOP_CACHE_ROOT` or `StateRoot/cache/desktop`. Environment backups exclude Desktop and external projects. Sanitize portable exports: atomic config carries identity, bindings, outbox and one-shot controls; `secrets.json` holds credentials.

Desktop stores spent Gateway credential lookup keys and expiry in `userData/gateway-access-spends.sqlite`, never the bearer credential. The Runtime stores its own Gateway spend history with its attachment; [Center](web-environment-center.md) owns its worker's history. Clearing a cache cannot reset replay protection.

`storagecontract` assigns locations, not formats. Leave retired `apps/notes/notes.sqlite` untouched; Workbench notes live in layout. `apps/personal-ui` includes client-scoped shell libraries and Environment-user terminal/navigation records in backup. Desktop's snapshot is startup cache, never alternate writer. See [appearance migration](../desktop/desktop-shell-theme-state.md); `scripts/migrate_local_personal_ui.mjs` preserves input and omits SSH/provider placement.

- ReDevPlugin owns opaque `apps/plugins/platform`, author workspaces and migrations. Retired roots block admission. Redeven owns `apps/plugin-creation`, market snapshots/adoption outbox outside platform and `ai/agent-plugins`.
- Keep managed skills under `apps/skills/{packages,state.json,sources.json}`. Reject linked/non-directory ancestors and linked metadata; retired metadata blocks Flower. Keep source/disabled decisions with files and explicit `.agents/skills` without Home fallback.
- Open product workflows and upstream schedules SQLite stores under `apps/automation` before admission; see [workflows](automation-workflows.md). Account `apps/automation/runs` once, separate from projects and exports.
- Templates own no workspace/data. Read-only install review allocates service ID; `instances/<service-id>/workspace`, plus Host `install`, `data`, `logs`, belong to the instance. Only pending install initializes admitted workspace with `.service-owner`. Missing ready paths or symlink replacements fail. Rooted removal protects StateDir/other services. External workspaces stay user-owned; old family data is relocation input only.
- Flower uses `task-files/<ThreadID>/scratch` for every profile. Project/plugin/author sources are explicit targets. Stdio [MCP](../ai/mcp-runtime.md) uses `ai/mcp/servers/<MCPID>/work` or authorized external directory; placement is not a sandbox.
- Terminal requires absolute cache; Floeterm owns `cache/terminal/shell-init`. Desktop launch logs under `diagnostics/desktop-runtime/launch-*` are not handshakes. Install defaults to `StateRoot/bin` including Ripgrep; Flower extends PATH only from explicit `REDEVEN_CLI_PATH`. Browser extensions in Home/Snap and Native Messaging OS registration are external.

## Storage inspection

Admin/no-store reads immediately return memory and share one scan, fresh five minutes. Hide stops polling, not work. Shutdown cancels/joins; new listener resets. No startup traversal, durable scan cache or upstream DB inspection. Count completed directory-relative batches, including nested links themselves; linked roots/ancestors and read errors are unavailable. Distinguish pending, missing and unavailable. Report time/count/top 12 immediate children and remainder. OS capacity is separate, not inferred allocation.

Exclude independently owned subtrees. Flower groups `ai`, `computer/keyframes` and `task-files`; count `flower_media` once outside `computer`. Missing media is zero; pending/unreadable suppresses only Flower aggregate. Page task directories 20 lexically, with scoped summary titles, no history or actions on absent/deleted/foreign threads. Open exact Tessiven bindings without losing drafts; failed pages retain rows/coverage.

Separate Environment backup (including identity/auth/TLS/web/container/Gateway), device excluding nested Environment, and external bound paths. Enumerate owners, never scan Home/external data: page owner-filtered Automation records by 50 and service bindings; read MCP/skills/browser registrations, authenticated Desktop and executing binary. Paths may have several owners and add no bytes. Missing owners fail visibly. Show disk then locations; numbers only for complete counts. Open routes to owner. Hide fences replies; access loss clears.

Cleanup needs confirmed admin/RWX and live owner. Task files honor work/input/queue/process/download gates; preserve history, attachments and projects. Browser locks require a known stopped profile; remove declared Chromium web/code/GPU/shader caches only, never session/site data, history, downloads, helpers or packages. Keep referenced keyframes. Icon owner coordinates readers and clears memory/disk. Rooted removal rejects client paths, links and special files, preserving roots. Report confirmed counts or unknown; invalidate even partial removal/older scans. No inferred retry safety.

# Pre-release relocation

Stop selected Environment/services. `scripts/relocate_environment_storage.py --state-dir <absolute> [--apply]` preflights platform/skills, Automation and service data together. Require owner locks, journals and verified bytes; never relocate on startup or use retired paths as fallback.

- `scripts/relocate_service_data.py` moves unique family data to the bound instance, changing only binding/digest. Require stopped intent/observation, no live/ambiguous process, settled operations, disjoint roots and ordinary unique files. Verify on resume; keep workspace/receipts.
- `scripts/relocate_prerelease_storage.py` previews exact state/skills paths. Apply under stopped lease. Keep SQLite/sidecars opaque; reject orphan sidecars, conflicts, drift and special files. Allow only confined relative author links after non-following chain validation and opaque hashing. Preserve shared skill originals. Journal bytes, fingerprints and lexical/canonical scope; resume with same arguments. Move interrupted stages aside outside Environment and revalidate.
- `scripts/repair_prerelease_plugin_threads.py --state-dir <absolute> --bindings <json>` previews released-API export. Lock Runtime/author, verify DB kind/version then atomically repair exact directories. Unknown/missing/unrelated input fails unchanged; repeat no-op. Preserve frozen launches, settings and upstream stores.

## Automation run relocation

`scripts/relocate_automation_workspaces.py --state-dir <absolute>` previews. Apply requires stopped Runtime/automation locks, terminal runs/attempts, verified markers, ordinary unique files, disjoint unlinked roots and known formats. Drift/conflict leaves inputs unchanged. `apps/automation/workspace-relocation.json` fences admission through verified copy, flush, publish and cleanup. Resume under locks, keep completed journal. Preserve definition/result/history bytes and effect revisions; advance run/context revisions. `previous_directory` maps historical reads to current tree only. Verify surviving inventory before deleting owned source; never parents/siblings.

For a moved Environment preview `--state-dir <current> --rebind-from-state-dir <previous>` then apply. Rebind only verified run/attempt paths and revisions already at destination; preserve aliases, files and journal. Never access old root.

## Upstream format boundary

Flower resolves a caller-selected `StateRoot` alias before opening persistent storage. Managed directories below that root must pass their existing file identity checks. Runtime control clients can still use the short socket path under the selected root.

Floret owns domain/logical migration. Consume published modules with `GOWORK=off`. Open compatible history before readiness; old readers report too-new, not corrupt. No schema edit, downgrade or cache-deletion repair.

## Development startup

`dev_desktop.sh` checks placement before stopping/building. `--relocate-storage` previews, stops, applies and verifies only selected `REDEVEN_STATE_ROOT`; incompatible with `--no-stop`/`--stop-only`. Failed preview leaves Runtime running. Apply revalidates locks/inputs.

# Boundaries

Flower recovery includes only declared conversation, read-state, upload and media data. Other owners retain plugins, skills, task files, projects and Desktop state; their cleanup is separate.

# Evidence

Storage, cachecleanup and Settings/Tessiven tests exercise accounting, scoped cleanup, cancellation, navigation and draft retention. Relocation tests check offline identity and atomicity.

The 20,000-file macOS arm64 benchmark (three iterations, 2026-11-16) measured 1.555s before and 64.8ms after; this fixture does not guarantee universal latency.
