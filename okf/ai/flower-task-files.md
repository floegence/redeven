---
type: AI Runtime Contract
title: Flower working files and deliverables
tags: [flower, files, tools, storage, permissions]
lifecycle: contract
reviewed_at: "2026-12-15"
---
# Summary

Every newly created Flower thread owns independent scratch in runtime state. Scratch retains working files across turns and is subject to explicit cleanup. Private roots confer no sibling authority and cwd only resolves paths. Files are discovered through authorized canonical results, never crawled or mirrored. Settings/upload claims publish transactionally under deletion admission; original filesystem policy remains authoritative.

# Contract

## Placement and authority

Every new ordinary thread gets `StateDir/task-files/ThreadID/scratch` (`FLOWER_SCRATCH_DIR`). Relative operations use selected directory or, if none, scratch. Cleaning scratch never cleans the project. Unavailable/redirected cwd never retargets. Workflows keep attempt cwd. `WorkingDir` selects project; `WorkingDirBound` makes it execution cwd. Rules, grouping and recents keep project identity; Tessiven does not inherit it. Plugin Source and workflows remain owner-bound.

Prepare scratch before publishing settings. `.workspace-owner` and `workspace_ready` distinguish first preparation from lost/foreign roots. Missing, foreign or linked scratch → `THREAD_WORKSPACE_UNAVAILABLE`, not project/Home/process fallback. Resolve StateDir physically for task paths only. Production uses installed assets/embedded skills, not checkout/cwd. Report paths, variables and cleanup, not prescribed deliverables. Children get scratch, not `FLOWER_STAGING_DIR`/`FLOWER_OUTPUT_DIR`; keep Home/cache/TMPDIR. Reject escaping links, sibling threads/runs and DBs. External historical roots use ordinary policy.

## Historical admission

14→15 removes per-command directory mode; 15→16 leaves existing settings unbound. Retained commands, Retry and Fork keep original cwd semantics even with a selected project. Never rewrite past files/paths/effects. Before live admission prepare outstanding scratch in indexed batches of 100. Restart never recreates lost storage. No workspace preparation during restore staging.

## Fork and recovery

Context-only side conversations stage just their provenance, then prepare fresh scratch as cwd without inheriting a project binding or reading the parent's working tree. The model sees inherited paths and terminal IDs as historical references.

Ordinary Fork and explicit side copies copy current scratch even for historical cuts. External finals/projects stay shared. Replace owner/Fork markers; map scratch-relative paths with bounded ancestor access, not history rewriting. Gate source admission/cleanup and drain or reject unreaped processes. Preserve executable bits; verify identity, size, time and tree. Copy relative symlinks as links after staging files and directories. Resolve each through the staged root before publication; reject absolute, escaping, dangling and cyclic links. Reject hard links and special files. Publish by complete rename only. Exact canonical retry retains destination edits. Recheck ownership on removal. Gated 50-name sweeps skip in-flight work and reap unadmitted stages/marked Forks without settings, except matching staged/renamed [recoverable side forks](flower-thread-fork-coordination.md#parent-scoped-membership). Retain ownership markers and descendant files during source cleanup.

## Delivery and discovery

The model sees the applicable `file_present` scope. Ordinary threads accept existing authorized regular files outside application state. Scratch holds intermediate files only. Managed attempts use the bound run’s `outputs/`. Rejections for scratch, state and non-output run files report `INVALID_PATH` with distinct reasons and required locations. Activity localizes the reason and keeps the original diagnostic expandable. Exact historical messages are display-only and never change status or authorize retries.

Verify identity/size/mtime and hash cancellably without copying or moving. Return title/path/MIME/size/hash/time and endpoint/thread/turn/run. Discover from canonical successes (50/page, 32 KiB each), across restart/Fork. No crawl/ledger. Size/mtime signal availability, not current digest. Automation adds `automation_run_id`/`run_path`; authorize exact run/thread and migrated alias. Cleanup excludes run outputs.

List deliveries/uploads by default and transients/tool images in Process files. Fetch 50 rows with 128-byte previews on viewport demand, crossing empty/search pages. Retry repeated cursors. Pause for child/temporary previews. Preserve rows/query/scroll across same-owner refresh, close and failure. Fence late reads. Close on folder handoff. Env uses rich renderers. Desktop offers image/PDF/text/Markdown/opaque HTML or Download.

`loadTaskFile` reauthorizes each 256 KiB and rejects offset/version drift. Require complete documents ≤20 MiB. For [paged text](../ui/file-preview-viewport-and-rendering.md#bounded-reads), read only the section and UTF-8 lookahead at the requested offset. Show progress and cancel on close. Streaming downloads still need browser Blob memory.

The published thread-item cursor requires leaf ancestry, surviving appends and expiring on branch replacement. Reserve the Files viewport during paging/errors. Size temporary and process views to content.

## Downloads and panel

Enqueue before choosing destination. Retry exact authorized source/thread/runtime via validated chunks or attachment reader, not cached URL/Blob. Manager owns progress/cancel/finalization; late results cannot reverse cancel, nor cancel during finalization. Navigation stops preview only. Native Reveal/Open, explicit browser handoff. Retain until exit/Clear finished; do not import OS history.

Scroll only bounded listing; keep search/navigation/storage actions visible. Filter known kinds, fall back to All if unavailable. Distinguish same names by relative parent/time/origin, act on exact file. No totals/manual paging. Temporary entries offer Back and confirmed owner cleanup. No blanket Process files delete.

## Cleanup/deletion

List ≤200 after scanning ≤10,000 entries; report truncation/lower bound. Confirm RWX, pin roots, reject links and verify opened identity. Active/queued/input/work, unreaped terminals and downloads block cleanup. Delete settles work and stops owned terminals; only force explicitly cancels. Resume settings cleanup only after Summary `ErrThreadDeleted`. Maintenance: 50 settings/pass, bounded waits, advance past failures and retry next cycle. Files before product/child records, anchors last. Preserve uploads/images on cleanup; delete releases claims subject to canonical queue/Fork/ref retention. Exclude finals, disclose project-local state. Archive implies no delete/TTL.

Clear ordinary task-root entries and recreate empty scratch, retaining owner/Fork markers. Hide markers in listing but include ordinary files and historical subdirectories. Read-only access never creates missing directories.

# Boundaries

Legacy tmp/task-evidence names confer no ownership: explicit inspect/delete only, no guessed relocation. Logs and snapshots have separate owners.

# Evidence

[Provider and Activity](../../internal/ai/image_delivery_integration_test.go) and [browser tests](../../internal/envapp/ui_src/src/ui/FlowerSurface.toolFailures.browser.test.tsx) share the same diagnostics.

scratch_working_dir and thread_workspace tests cover independent roots, arbitrary launch directories, embedded skills, actual relative file/shell execution, restart, historical authority and missing roots. Product schema tests verify migration preservation, restart idempotency and transactional failure/cancellation/panic rollback. task_files/conversation_files tests and both-host browser suites cover provenance/restart/partial reads/identity/cleanup. Opt-in real deepseek-flash task_files_qualification uses isolated unchanged config/secrets and checks explicitly requested scratch placement, cross-turn/Fork/ancestor cleanup/restart/finals.
