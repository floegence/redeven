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

`StateRoot` resolves from explicit input, `REDEVEN_STATE_ROOT`, then `~/.redeven`; `StateDir` is `StateRoot/local-environment`. Device registrations use `StateRoot/catalog`; Gateway's shared resolver honors its dedicated override before `StateRoot/gateways/default/state`. Center requires an explicit root. Electron userData holds Desktop credentials/preferences, never disposable cache. Desktop cache uses `REDEVEN_DESKTOP_CACHE_ROOT` or `StateRoot/cache/desktop`; only its owner reacquires, verifies or evicts. Environment backups exclude Desktop and external projects. Sanitize portable exports: atomic config includes identity/bindings/outbox/one-shot controls, and `secrets.json` contains credentials.

`storagecontract` declares Environment placements; feature owners retain formats and lifecycle. The standalone Notes overlay is retired. Runtime no longer opens or creates `apps/notes/notes.sqlite`; existing files stay untouched in the Environment. Workbench canvas notes remain part of the Workbench layout.

`apps/personal-ui` holds atomic private records. Shell selections and the full portable library are scoped to the authenticated owner and viewing client; terminal and navigation stay scoped to the Environment user. Environment backup includes both. Desktop reads shell appearance only from its local Runtime; its device snapshot is a startup cache, never an alternate write destination. See [shell appearance](../desktop/desktop-shell-theme-state.md) for migration precedence. The optional `scripts/migrate_local_personal_ui.mjs` local development migration preserves its original input and never imports SSH or provider placement.

- ReDevPlugin owns opaque `apps/plugins/platform` including author workspaces and migrations. Retired roots block admission unchanged. Redeven owns `apps/plugin-creation`, market snapshots/adoption outbox outside `platform`, and `ai/agent-plugins`.
- Managed skills use `apps/skills/{packages,state.json,sources.json}`. Reject linked/non-directory ancestors and linked metadata. Disabled/source decisions follow files; retired metadata blocks Flower. Explicit `.agents/skills` is shared without Home fallback.
- Automation opens product `workflows.sqlite` and upstream `schedules.sqlite` under `apps/automation` before admission; [workflows](automation-workflows.md) owns migration. Runs use `apps/automation/runs`, accounted once and opened in Automation. Projects and exports are separate.
- Templates have no workspace or data path. Read-only installation review allocates the service ID; instance workspaces use `instances/<service-id>/workspace` and Host roots add `install`, `data`, `logs`. Only pending installation can initialize the admitted workspace with its `.service-owner` marker. Missing ready paths and symlink replacements fail. Rooted deletion protects `StateDir` and other service references. Explicit external workspaces stay user-owned; old family data bindings are relocation inputs only.
- Every Flower profile uses `task-files/<ThreadID>/scratch`; projects, plugin sources and author workspaces are explicit targets. Ordinary stdio [MCP](../ai/mcp-runtime.md) uses `ai/mcp/servers/<MCPID>/work` or an authorized external directory. Placement is not an OS sandbox.
- Terminal needs an explicit absolute cache, with published Floeterm shell initialization under `cache/terminal/shell-init`. Desktop Runtime logs survive under `diagnostics/desktop-runtime/launch-*`, separate from handshakes. Install defaults to `StateRoot/bin` and contains its Ripgrep packages. Flower only adds a CLI directory to `PATH` from explicit `REDEVEN_CLI_PATH`.
- Unpacked browser extensions use a visible Home or Snap-confined installation folder; Native Messaging follows OS registration placement. Report these as external registrations.

## Storage inspection

Admin/no-store reads return memory immediately and share one first-read/refresh scan. Fresh for five minutes; show stale during refresh. Hide stops polling, not work. Shutdown cancels/joins, new listener resets; canceled results never publish. No startup traversal, durable cache or upstream DB reads.

Complete directory-relative batched reads without cutoff. Count nested links themselves; linked roots/ancestors and read errors are unavailable. Distinguish pending/missing/unavailable. Show count/time/top 12 immediate children and remainder without rescanning. OS capacity is independent; no inferred Environment total or physical allocation. Exclude independently owned nested trees. Flower groups `ai`, `computer/keyframes` and `task-files`; `flower_media` counts once, outside `computer`. Missing media counts zero, pending/unreadable suppress only Flower aggregate. Task directories page 20 lexically with scoped summary titles/cleanup, no history. Absent/deleted/foreign threads get no action; exact Tessiven links retain owner, bindings and draft. Preserve failed-page rows and refresh coverage.

Show backup scope for Environment (including auth/identity/TLS/web/container/Gateway records), device (excludes Environment even if nested), and bound paths. Read owner records: 50 owner-filtered automation drafts/publications/runs per page, paged service bindings, MCP/skills/browser registrations; authenticated Desktop bridge reports local paths, executing binary reports install. No second registry, Home scan or external traversal. Bound paths add no bytes and may have multiple owners; missing owners fail visibly.

Disk first, then locations; only complete counts get numbers/bars. Expand in place and Open routes to owner. Preserve focus/order/results with Retry; hide fences replies, access/scope loss clears. Localized hover/focus/tap help closes alone on Escape. No generic editor, cleanup or retired restore.

Confirmed admin/RWX cleanup by live owner only. Task files use canonical work/input/queue/process gates and block downloads; preserve history/attachments/projects. Browser admission/process locks require known stopped profiles; only declared Chromium caches (web/code/GPU/shader), not sessions, site data/history, downloads, helpers/packages. Referenced keyframes stay. Icon owner coordinates readers and clears memory/disk. Rooted removal rejects client paths/links/special files and preserves cache roots. Report confirmed counts or unknown, invalidate even on partial removal or older scan. No inferred retry safety.

# Pre-release relocation

Stop selected Environment and services. `scripts/relocate_environment_storage.py --state-dir <absolute> [--apply]` preflights platform/skills, automation and service data before applying. Keep owner locks, admission journals and byte verification. No startup relocation/alternate layout.

- `scripts/relocate_service_data.py`: unique `families/<family>/data` to `instances/<service>/data`; change only binding/digest. Require stopped intent/observation, no live/ambiguous process, settled operations, disjoint roots and ordinary unique files. Verify bytes on resume; preserve workspaces/receipts.
- `scripts/relocate_prerelease_storage.py --state-dir <absolute> [--skills-source <absolute>]`: preview; apply requires stopped lease. Opaque SQLite/sidecars, no orphan sidecars, conflicts, drift or special files. Only confined relative author symlinks after non-following chain validation and opaque hashing. Shared skills keep originals, rewrite product paths only. Journal bytes/fingerprints and lexical/canonical scope, require same args on resume. Move interrupted stages outside Environment without deleting, then revalidate.
- `scripts/repair_prerelease_plugin_threads.py --state-dir <absolute> --bindings <json>`: preview released-API export; lock Runtime/author and verify DB kind/version before atomic exact directory changes. Unknown/missing/unrelated fails unchanged, repeat no-op. Preserve frozen launches/settings and upstream stores.

## Automation run relocation

`scripts/relocate_automation_workspaces.py --state-dir <absolute>` previews; `--apply` requires stopped Runtime/automation locks, terminal runs/attempts, markers, ordinary unique files, unlinked disjoint roots and known formats. Drift/conflict fails unchanged. `apps/automation/workspace-relocation.json` fences admission through verified copy/flush/publication/cleanup; resume under locks and retain completed journals. Preserve definition/result/history bytes and effect revisions, advance run/context revisions. `previous_directory` resolves historical reads into current tree, never old location/writes. Cleanup verifies surviving inventory, no parents/siblings.

Moved Environment: preview `--state-dir <current> --rebind-from-state-dir <previous>`, then explicit apply. Update only run/attempt paths and revisions for verified trees already at managed destination. Retain journal, historical read aliases and files; never access old root or rewrite unrelated paths.

## Upstream format boundary

Published Floret owns its domain/logical migration fences. Consume published GOWORK=off; no schema edits/downgrades. Compatible builds open retained history before readiness; old readers report too-new, not corrupt. Cache deletion cannot fix formats.

## Development startup

`dev_desktop.sh` checks placement before stop/build and shows the exact `REDEVEN_STATE_ROOT` recovery command. Explicit `--relocate-storage` previews, stops, applies and verifies the selected profile; incompatible with `--no-stop`/`--stop-only`. Preview failure leaves it running; apply revalidates locks and inputs.

# Boundaries

Flower recovery covers only its declared conversation/read-state/upload/media collection. Plugins, skills, task files, user projects and Desktop state are excluded. Existing owner-specific cleanup and recovery remain authoritative.

# Evidence

Storage, cachecleanup and Settings/Tessiven tests exercise accounting, scoped cleanup, cancellation, navigation and draft retention. Relocation tests check offline identity and atomicity.

The 20,000-file macOS arm64 benchmark (three iterations, 2026-11-16) measured 1.555s before and 64.8ms after; this fixture does not guarantee universal latency.
