---
type: Storage Contract
title: Product storage placement and lifecycle
tags: [storage, desktop, plugins, skills, recovery]
lifecycle: contract
reviewed_at: "2026-12-20"
---
# Summary

Redeven allocates feature roots; published upstream owners retain opaque formats. Inspection publishes completed location measurements separately from OS disk capacity. Environment, Desktop and external projects have distinct backup ownership. Relocation is explicit and offline with verified recovery; inspection grants neither deletion nor backup-success authority.

# Contract

Resolve `StateRoot`: explicit → `REDEVEN_STATE_ROOT` → `~/.redeven`. `StateDir=StateRoot/local-environment`; registrations `StateRoot/catalog`; Gateway override or `StateRoot/gateways/default/state`. Center requires explicit root. Electron userData owns credentials/preferences. Only cache owner may reacquire/evict `REDEVEN_DESKTOP_CACHE_ROOT` or `StateRoot/cache/desktop`. Environment backup excludes Desktop and external projects. Sanitize portable exports: atomic config contains identity/bindings/outbox/one-shot controls; `secrets.json` holds credentials.

Spent Gateway lookup keys/expiry (never bearer) live in Desktop `userData/gateway-access-spends.sqlite`, Runtime attachment and [Center](web-environment-center.md) worker respectively. Cache clearing cannot reset replay protection.

`storagecontract` assigns locations, not formats:

- Leave retired `apps/notes/notes.sqlite` untouched; Workbench notes belong to layout. Back up `apps/personal-ui` client-scoped shell libraries and Environment-user terminal/navigation records. Desktop snapshot is startup cache only. [Appearance migration](../desktop/desktop-shell-theme-state.md); `scripts/migrate_local_personal_ui.mjs` retains input, excludes SSH/provider placement.
- ReDevPlugin owns opaque `apps/plugins/platform`, author workspaces and migrations. Retired roots block admission. Redeven owns `apps/plugin-creation`, external market snapshots/adoption outbox and `ai/agent-plugins`.
- `apps/skills/{packages,state.json,sources.json}`: reject linked/non-directory ancestors or linked metadata. Retired metadata blocks Redi. Keep source/disabled decisions with files, explicit `.agents/skills`, no Home fallback.
- Open Redeven-owned workflow and schedule stores under `apps/automation` before admission. Count `apps/automation/runs` once, separate from projects/exports. [Workflows](automation-workflows.md)
- [Docs](documents.md) owns persistent Environment document content, [Sheets workbooks](sheets.md), versions, [roles, document names and discussions](document-collaboration.md), invitations, [team spaces, inherited roles, notifications and tracked revisions](document-teams.md), private suggestions, chat links, personal organization, writing conversations, [search projections, links and joint reviews](document-knowledge.md) under `apps/documents`. Only Docs manages the store.
- Projects owns `apps/projects/projects.sqlite` and `apps/projects/materials`; project repository paths remain external references, and role/thread membership does not copy or migrate Floret history. [Project workspaces](project-workspaces.md)
- Templates own no data. Read-only review allocates service ID. Instance owns `instances/<service-id>/workspace` and Host `install,data,logs`. Only pending install initializes `.service-owner`; missing ready paths/linked replacements fail. Rooted removal protects StateDir/other services. External workspaces user-owned; family data is relocation input only.
- All Redi profiles use `task-files/<ThreadID>/scratch`; projects/plugin/author sources are explicit targets. Stdio [MCP](../ai/mcp-runtime.md) uses `ai/mcp/servers/<MCPID>/work` or authorized external cwd, not a sandbox.
- Terminal requires absolute cache; Floeterm owns `cache/terminal/shell-init`. `diagnostics/desktop-runtime/launch-*` logs are not handshakes. Install (including Ripgrep) defaults to `StateRoot/bin`; Redi extends PATH only via `REDEVEN_CLI_PATH`. Home/Snap browser extensions and OS Native Messaging registration are external.

## Storage inspection

Admin/no-store reads return memory immediately and share one scan (fresh 5 min). Hide stops polling, not work. Shutdown cancels/joins; new listener resets. No startup traversal, persistent scan cache or upstream DB inspection. Count completed directory-relative batches, including nested links themselves. Linked root/ancestor or read error is unavailable, distinct from pending/missing. Report time/count/top 12 immediate children/remainder. OS capacity is separate.

Exclude independent subtrees. Redi groups `ai`, `computer/keyframes`, `task-files`; count `flower_media` once outside `computer`. Missing media counts zero; pending/unreadable suppresses only Redi aggregate. Page task dirs 20 lexically; scoped summary titles only, no history/actions for absent/deleted/foreign threads. Exact Tessiven binding opens without draft loss; failed page retains rows/coverage.

Separate Environment (identity/auth/TLS/web/container/Gateway), device excluding nested Environment, and external bindings. Enumerate owners, never scan Home or external data: owner-filtered Automation pages of 50, service bindings, MCP/skills/browser registrations, authenticated Desktop and executing binary. Shared paths add no bytes. Missing owner fails visibly. Show disk then locations; only complete measurements numeric. Open via owner. Hide fences replies, access loss clears.

Cleanup requires confirmed admin/RWX and live owner. [Task cleanup](../ai/flower-task-files.md#cleanupdeletion) preserves history, attachments and projects and blocks on work/input/queue/process/download. Browser requires locked stopped profile; remove declared Chromium web/code/GPU/shader caches only. Keep sessions/site data, history, downloads, helpers/packages and referenced keyframes. Icon owner coordinates readers and clears memory/disk. Rooted removal preserves roots, rejects client paths, links and special files. Report confirmed counts or unknown; invalidate partial removals and stale scans. No inferred retry.

# Pre-release relocation

Stop selected Environment/services. `scripts/relocate_environment_storage.py --state-dir <absolute> [--apply]` preflights platform/skills, Automation and service data together. Require locks, journals and verified bytes. No startup relocation or retired fallback.

- `scripts/relocate_service_data.py`: move unique family data into bound instance, change binding/digest only. Require stopped intent/observation, no live/ambiguous process, settled operations, disjoint roots and ordinary unique files. Verify on resume; keep workspace/receipts.
- `scripts/relocate_prerelease_storage.py`: preview exact state/skills paths; apply under stopped lease. Opaque SQLite/sidecars; reject orphan sidecars, conflict, drift and special files. Only confined relative author links after non-following chain validation/opaque hashing. Retain shared skill originals. Journal bytes/fingerprints/lexical and canonical scope. Same arguments on resume; move interrupted stages outside Environment and revalidate.
- `scripts/repair_prerelease_plugin_threads.py --state-dir <absolute> --bindings <json>`: preview released-API export. Lock Runtime/author; verify DB kind/version before atomic repair of exact directories. Unknown/missing/unrelated input unchanged. Repeat no-op. Retain frozen launches/settings/stores.

## Automation run relocation

`scripts/relocate_automation_workspaces.py --state-dir <absolute>` previews. Apply only with stopped Runtime/automation locks, terminal runs/attempts, verified markers, ordinary unique files, disjoint unlinked roots and known formats. Drift/conflict leaves inputs unchanged. `apps/automation/workspace-relocation.json` fences admission through verified copy/flush/publish/cleanup. Resume locked; keep completed journal. Preserve definition/result/history bytes and effect revisions, advance run/context revisions. `previous_directory` maps historical reads only. Verify surviving inventory before removing owned source, never parent/sibling.

Moved Environment: preview `--state-dir <current> --rebind-from-state-dir <previous>` before apply. Rebind only verified destination run/attempt paths/revisions. Retain aliases/files/journal; no old-root access.

## Upstream format boundary

Resolve caller-selected StateRoot alias physically for Redi. Managed directories below it still require file identity checks. Runtime control clients may use short socket path. Published Floret (`GOWORK=off`) owns domain/logical migration. Open compatible history before readiness; too-new is not corrupt. No schema edit, downgrade or cache-deletion repair. [Complete-set recovery](../ai/flower-backup-and-recovery.md)

## Development startup

`dev_desktop.sh` preflights before stop/build. `--relocate-storage` previews/stops/applies/verifies selected `REDEVEN_STATE_ROOT` only; incompatible with `--no-stop`/`--stop-only`. Failed preview leaves Runtime running. Apply rechecks locks/inputs.

# Boundaries

Redi recovery includes declared conversation, read-state, upload and media data only. Plugins, skills, task files, projects and Desktop retain their own cleanup owners.

# Evidence

Storage, cachecleanup and Settings/Tessiven tests exercise accounting, scoped cleanup, cancellation, navigation and draft retention. Relocation tests check offline identity and atomicity.

The 20,000-file macOS arm64 benchmark (three iterations, 2026-11-16) measured 1.555s before and 64.8ms after; this fixture does not guarantee universal latency.
