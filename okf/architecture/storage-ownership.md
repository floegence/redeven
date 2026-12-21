---
type: Storage Contract
title: Product storage placement and lifecycle
tags: [storage, desktop, plugins, skills, recovery]
lifecycle: contract
reviewed_at: "2026-12-20"
---
# Summary

Redeven allocates roots. Upstream owners retain opaque formats. Measure complete locations separately from OS capacity. Environment, Desktop and external projects have distinct backup owners. Relocation requires explicit offline verification. Inspection authorizes neither deletion nor backup confirmation.

# Contract

Resolve `StateRoot` by explicit setting → `REDEVEN_STATE_ROOT` → `~/.redeven`. Use `StateDir=StateRoot/local-environment`, `StateRoot/catalog` for registrations and `StateRoot/gateways/default/state` unless overridden. Center requires explicit root. Electron userData owns preferences/credentials. Only cache owner manages `REDEVEN_DESKTOP_CACHE_ROOT` or `StateRoot/cache/desktop`. Environment backups exclude Desktop and external projects. Sanitize exports of atomic config (identity/bindings/outbox/one-shot controls) and `secrets.json` credentials.

Record spent Gateway lookup keys and expiry, never bearer tokens, in Desktop `userData/gateway-access-spends.sqlite`, Runtime attachment and [Center](web-environment-center.md) worker. Cache clearing preserves replay protection.

`storagecontract` assigns paths only.

- Leave retired `apps/notes/notes.sqlite` untouched. Layout owns Workbench notes. Back up `apps/personal-ui` client shell libraries and Environment-user terminal/navigation records. Desktop snapshots cache startup only. [Appearance migration](../desktop/desktop-shell-theme-state.md) via `scripts/migrate_local_personal_ui.mjs` preserves inputs excluding SSH/provider placement.
- ReDevPlugin owns opaque `apps/plugins/platform`, author workspaces and migrations. Retired roots block admission. Redeven owns `apps/plugin-creation`, external market snapshots/adoption outbox and `ai/agent-plugins`.
- `apps/skills/{packages,state.json,sources.json}` rejects linked or non-directory ancestors and linked metadata. Retired metadata blocks Redi. Keep source and disabled choices with files. Use explicit `.agents/skills` without Home fallback.
- Open [Workflows](automation-workflows.md) and schedules in `apps/automation` before admission. Count `apps/automation/runs` once apart from projects/exports.
- [Docs](documents.md) alone manages `apps/documents` including content, [Sheets workbooks](sheets.md), versions, [roles, document names and discussions](document-collaboration.md), invitations, [team spaces, inherited roles, notifications and tracked revisions](document-teams.md), private suggestions, chat links, personal organization, writing conversations and [search projections, links and joint reviews](document-knowledge.md).
- [Project workspaces](project-workspaces.md) own `apps/projects/projects.sqlite` and `apps/projects/materials`. Repositories stay external. Membership never copies Floret history.
- Templates own nothing. Review allocates service ID. Instance owns `instances/<service-id>/workspace` and Host `install,data,logs`. Only pending install initializes `.service-owner`. Reject missing ready paths or linked replacements. Root cleanup protects StateDir and peers. External workspaces remain user-owned. Family data serves relocation only.
- All Redi profiles use `task-files/<ThreadID>/scratch` with explicit project/plugin/author targets. Stdio [MCP](../ai/mcp-runtime.md) uses `ai/mcp/servers/<MCPID>/work` or authorized external cwd without confinement.
- Terminal requires an absolute cache root. Floeterm owns `cache/terminal/shell-init`. `diagnostics/desktop-runtime/launch-*` logs cannot establish readiness. Install including Ripgrep defaults to `StateRoot/bin`. Extend Redi PATH only via `REDEVEN_CLI_PATH`. Home/Snap extensions and Native Messaging registration stay external.

## Storage inspection

Admin no-store reads return memory immediately. Share one scan, fresh 5 min. Hiding stops polling only. Shutdown cancels and joins. Reset per listener. No startup traversal, persistence or upstream DB reads. Count completed relative batches including nested links themselves. Linked roots/ancestors and errors mean unavailable, distinct from pending/missing. Show time, count, top 12 immediate children and remainder.

Exclude independent subtrees. Group Redi `ai`, `computer/keyframes` and `task-files`. Count `flower_media` once outside `computer`. Missing means zero. Pending/unreadable hides Redi total only. Page task directories lexically by 20 with scoped titles only. Exclude history/actions for missing/deleted/foreign threads. Preserve drafts on exact Tessiven open and rows/coverage on failed page.

Separate Environment (identity/auth/TLS/web/container/Gateway), remaining device and external bindings. List owners without scanning Home/external data. Include owner-filtered Automation pages of 50, services, MCP/skills/browser registrations, authenticated Desktop and running binary. Flag missing owners. Shared paths add zero. Show disk before locations, numbers only when complete. Open via owner. Hide fences replies. Access loss clears.

Cleanup needs confirmed admin/RWX and live owner. [Task cleanup](../ai/flower-task-files.md#cleanupdeletion) keeps history, attachments and projects. Block on work/input/queue/process/download. Lock stopped browser profile. Remove only declared Chromium web/code/GPU/shader caches. Preserve sessions, site data, history, downloads, helpers/packages and referenced keyframes. Icon owner coordinates readers and clears memory/disk. Preserve roots. Reject client paths, links and special files. Report confirmed counts or unknown. Invalidate partial removals and stale scans without inferred retry.

# Pre-release relocation

Stop selected Environment/services. `scripts/relocate_environment_storage.py --state-dir <absolute> [--apply]` jointly preflights platform/skills, Automation and services. Require locks, journals and verified bytes. Never relocate at startup or reuse retired paths.

- `scripts/relocate_service_data.py` moves unique family data to bound instance. Update binding/digest only. Require stopped intent and observation, no live/ambiguous process, settled operations, disjoint roots and ordinary unique files. Verify resume. Keep workspace/receipts.
- `scripts/relocate_prerelease_storage.py` previews state/skills paths. Apply under stopped lease. Keep SQLite/sidecars opaque. Reject orphan sidecars, conflicts, drift and special files. Accept only confined relative author links after non-following chain validation and opaque hashing. Preserve shared skill originals. Journal bytes, fingerprints and lexical/canonical scope. Resume with identical arguments. Move interrupted stages outside Environment and revalidate.
- `scripts/repair_prerelease_plugin_threads.py --state-dir <absolute> --bindings <json>` previews public API export. Lock Runtime/author and verify DB kind/version before atomic directory repair. Preserve unknown/missing/unrelated inputs and frozen launches/settings/stores. Repeat safely.

## Automation run relocation

Preview `scripts/relocate_automation_workspaces.py --state-dir <absolute>`. Apply under stopped Runtime/automation locks with terminal runs/attempts, verified markers, ordinary unique files, disjoint unlinked roots and known formats. Drift/conflicts preserve inputs. `apps/automation/workspace-relocation.json` fences admission through verified copy/flush/publish/cleanup. Resume locked and retain journal. Preserve definition/result/history bytes and effect revisions. Advance run/context revisions. Reserve `previous_directory` for historical reads. Verify inventory before removing owned source alone.

After moving Environment preview `--state-dir <current> --rebind-from-state-dir <previous>`. Apply only verified destination run/attempt paths and revisions. Preserve aliases/files/journal without accessing old root.

## Upstream format boundary

Resolve selected StateRoot aliases physically for Redi. Check identities below them. Allow short control sockets. Published Floret (`GOWORK=off`) owns domain/logical migration. Open compatible history before readiness. Distinguish newer data from corruption. No schema edits, downgrade or cache-deletion repairs. See [Complete-set recovery](../ai/flower-backup-and-recovery.md).

## Development startup

`dev_desktop.sh` preflights before stop/build. `--relocate-storage` previews/stops/applies/verifies the selected `REDEVEN_STATE_ROOT` only. Exclude `--no-stop` and `--stop-only`. Failed preview leaves Runtime running. Apply rechecks locks/inputs.

# Boundaries

Redi recovery covers declared conversation, read-state, upload and media only. Other owners clean their own data.

# Evidence

Storage, cachecleanup, Settings/Tessiven and relocation tests cover accounting, scoped cleanup, cancellation, draft navigation and atomic offline identity. On macOS arm64 the 20,000-file fixture improved from 1.555s to 64.8ms over three iterations (2026-11-16).
