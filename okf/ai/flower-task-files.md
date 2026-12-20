---
type: AI Runtime Contract
title: Redi working files and deliverables
tags: [flower, files, tools, storage, permissions]
lifecycle: contract
reviewed_at: "2026-12-20"
---
# Summary

Each Redi thread owns persistent, explicitly cleanable scratch. Files come from authorized canonical results. Directory selection and private roots grant no extra access. Publish settings and upload claims atomically under deletion admission and enforce filesystem policy.

# Contract

## Placement and authority

Create `StateDir/task-files/ThreadID/scratch` (`FLOWER_SCRATCH_DIR`) before ordinary settings. `WorkingDir` selects the project for rules, grouping and recents. `WorkingDirBound` makes it cwd, otherwise use scratch. Tessiven inherits no selection. Workflows keep attempt cwd and plugins their Source.

Resolve StateDir physically for task paths only. Verify `.workspace-owner` and `workspace_ready`. Missing, foreign or linked scratch fails with `THREAD_WORKSPACE_UNAVAILABLE`. Never retarget unavailable or redirected cwd. Reject link escapes, sibling threads/runs and DBs. Apply ordinary policy to external historical roots. Use installed assets and embedded skills. Report paths, variables and cleanup without prescribing deliverables. Children inherit scratch and normal Home/cache/TMPDIR, excluding `FLOWER_STAGING_DIR` and `FLOWER_OUTPUT_DIR`.

## Historical admission

14→15 drops per-command directory mode. 15→16 leaves existing settings unbound. Retained commands, Retry and Fork preserve cwd, files and effects. Prepare outstanding scratch in indexed batches of 100 before admission, never during restore staging or to replace lost storage.

## Fork and recovery

Context-only side threads stage provenance and use fresh scratch as cwd. Keep inherited terminal IDs and paths historical. Never read or bind the parent project during setup.

For an authorized context-only side thread, [parent_file_copy](../../internal/ai/side_files.go) fetches one current regular file by exact path within parent scratch. Recheck live parent access, creator, child and workspace ownership. Apply tool permissions. Share read access with running tools. Reject links, path escapes and observed changes before publishing an independent child copy. No parent freeze, terminal control or synchronization. [Attachments](flower-attachment-resources.md) retain their own authority.

Ordinary Fork and legacy side copies snapshot current scratch even at historical cuts. Share external finals/projects. Replace owner/Fork markers and map relative paths through bounded ancestry. Gate source admission and cleanup. Drain or reject unreaped processes. Verify identity, size, time and tree. Preserve executable bits. After staging files and directories, copy relative symlinks and resolve through staged root. Reject absolute, escaping, dangling or cyclic links, hard links and special files. Publish by complete rename. Exact replay preserves edits.

Recheck removal ownership. Gated 50-name sweeps reap unadmitted stages and marked Forks lacking settings. Skip active work and staged/renamed [recoverable side forks](flower-thread-fork-coordination.md#parent-scoped-membership). Preserve markers and descendant files.

## Delivery and discovery

Advertise `file_present` for authorized regular files outside application state or, for managed attempts, bound `outputs/`. Report `INVALID_PATH` with distinct reasons and required locations for scratch, state and other run paths. Activity localizes reasons with expandable originals. Historical messages are display-only.

Verify identity, size, mtime and hash cancellably in place. Return title/path/MIME/size/hash/time and endpoint/thread/turn/run. Discover canonical successes (50/page, 32 KiB each) through restart/Fork. Size/mtime indicate availability only. Automation adds `automation_run_id`/`run_path` with exact run/thread and migrated alias checks. Exclude outputs from cleanup.

List deliveries/uploads by default and transients/tool images in Process files. Fetch 50 rows with 128-byte previews on viewport demand, crossing empty/search pages. Retry repeated cursors. Pause for child/temporary previews. Preserve rows/query/scroll across same-owner refresh, close and failure. Fence late reads. Close on folder handoff. Env uses rich renderers. Desktop offers image/PDF/text/Markdown/opaque HTML or Download.

`loadTaskFile` reauthorizes each 256 KiB and rejects offset/version drift. Require complete documents ≤20 MiB. For [paged text](../ui/file-preview-viewport-and-rendering.md#bounded-reads), read only the section and UTF-8 lookahead at the requested offset. Show progress and cancel on close. Streaming downloads still need browser Blob memory.

The published thread-item cursor requires leaf ancestry, surviving appends and expiring on branch replacement. Reserve the Files viewport during paging/errors. Size temporary and process views to content.

## Downloads and panel

Enqueue before choosing destination. Retry exact authorized source/thread/runtime via validated chunks or attachment reader, not cached URL/Blob. Manager owns progress/cancel/finalization; late results cannot reverse cancel, nor cancel during finalization. Navigation stops preview only. Native Reveal/Open, explicit browser handoff. Retain until exit/Clear finished; do not import OS history.

Scroll only bounded listing; keep search/navigation/storage actions visible. Filter known kinds, fall back to All if unavailable. Distinguish same names by relative parent/time/origin, act on exact file. No totals/manual paging. Temporary entries offer Back and confirmed owner cleanup. No blanket Process files delete.

## Cleanup/deletion

Scan ≤10,000 entries, list ≤200 and report truncation/lower bound. Confirm RWX, pin roots, reject links and verify open identity. Active or queued inputs/work, unreaped terminals and downloads block cleanup. Delete settles work and stops owned terminals. Only explicit force cancels. Await Summary `ErrThreadDeleted` before settings cleanup. Process 50 settings/pass with bounded waits. Retry failures next cycle. Remove files before product/child records, anchors last. Preserve uploads/images until deletion releases claims subject to canonical queue/Fork/refs. Disclose project-local state. Exclude finals. Archive has no TTL or deletion.

Clear ordinary task-root entries and recreate empty scratch, retaining owner/Fork markers. Hide markers in listing but include ordinary files and historical subdirectories. Read-only access never creates missing directories.

# Boundaries

Legacy tmp/task-evidence names confer no ownership: explicit inspect/delete only, no guessed relocation. Logs and snapshots have separate owners.

# Evidence

[Provider and Activity](../../internal/ai/image_delivery_integration_test.go) and [browser tests](../../internal/envapp/ui_src/src/ui/FlowerSurface.toolFailures.browser.test.tsx) share the same diagnostics.

scratch_working_dir and thread_workspace tests verify isolation, launch independence, embedded skills, relative shell/file effects, restart, legacy authority and lost roots. Schema tests check preservation, idempotency and rollback on error/cancel/panic. task_files/conversation_files and both browser suites verify provenance, restart, partial reads, identity and cleanup. Opt-in deepseek-flash task_files_qualification isolates original config/secrets and checks requested scratch placement through turns, Fork, ancestor cleanup, restart and finals.
