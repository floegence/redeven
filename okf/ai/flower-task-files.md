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

Before settings create `StateDir/task-files/ThreadID/scratch` (`FLOWER_SCRATCH_DIR`). `WorkingDir` selects rules, grouping and recents. Use it as cwd only if `WorkingDirBound`, else scratch. Tessiven inherits no selection. Workflows keep attempt cwd, plugins Source.

Resolve physical StateDir only for tasks. Check `.workspace-owner` and `workspace_ready`. Fail missing, foreign or linked scratch with `THREAD_WORKSPACE_UNAVAILABLE`. Never retarget cwd. Reject escapes, sibling threads/runs and DBs. Apply normal policy to historical external roots. Use installed assets and embedded skills. Explain paths, variables and cleanup without prescribing delivery. Children inherit scratch and normal Home/cache/TMPDIR without `FLOWER_STAGING_DIR` or `FLOWER_OUTPUT_DIR`.

## Historical admission

14→15 removes per-command directory mode. 15→16 leaves settings unbound. Preserve cwd/files/effects through retained commands, Retry and Fork. Prepare pending scratch before admission in indexed batches of 100. Never prepare during restore or replace lost storage.

## Fork and recovery

Context-only side threads stage provenance in fresh scratch cwd without reading/binding the parent project. Inherited paths/terminal IDs are historical. [parent_file_copy](../../internal/ai/side_files.go) copies one current regular file by exact parent scratch path. Recheck live parent access, creator, child, workspace owner and tool permissions. Share reads with running tools. Reject links, escapes and changes before publishing an independent copy. No parent freeze, terminal control or sync. [Attachments](flower-attachment-resources.md) retain separate authority.

Ordinary Fork and legacy side copies snapshot current scratch even at historical cuts. Share external finals/projects. Replace owner/Fork markers. Map relative paths through bounded ancestry. Gate admission and cleanup. Drain or reject unreaped processes. Check identity, size, time and tree. Preserve execute bits. Stage files/directories then relative symlinks. Resolve within stage. Reject absolute, escaping, dangling, cyclic or hard links and special files. Rename atomically. Replay retains edits.

Recheck ownership. Gated 50-name sweeps remove unadmitted stages and marked Forks without settings. Spare active work, staged/renamed [recoverable forks](flower-thread-fork-coordination.md#parent-scoped-membership), markers and descendant files.

## Delivery and discovery

`file_present` accepts authorized regular files outside app state, or bound `outputs/` for managed attempts. `INVALID_PATH` distinguishes scratch, state and other runs with required locations. Activity localizes expandable originals. Historical messages only display.

Verify identity, size, mtime and hash cancellably in place. Return title/path/MIME/size/hash/time and endpoint/thread/turn/run. Page canonical successes through restart/Fork (50/page, 32 KiB each). Size/mtime only suggest availability. Automation adds `automation_run_id`/`run_path` after exact run/thread and migrated alias checks.

Default to deliveries/uploads. Put transients/tool images in Process files. Fetch 50 rows with 128-byte previews on demand across empty/search pages. Retry repeated cursors. Pause for child/temporary previews. Retain rows/query/scroll on same-owner refresh, close or failure. Fence late reads. Close on folder handoff. Env renders rich content. Desktop supports image/PDF/text/Markdown/opaque HTML or Download.

`loadTaskFile` reauthorizes every 256 KiB. Reject offset/version drift. Require documents complete and ≤20 MiB. Read [paged text](../ui/file-preview-viewport-and-rendering.md#bounded-reads) only at requested offset plus UTF-8 lookahead. Show progress. Cancel on close. Streaming still requires browser Blob memory.

Leaf-ancestry cursors survive appends but expire on branch replacement. Reserve Files viewport on paging/errors. Fit temporary/process views to content.

## Downloads and panel

Queue before destination choice. Retry exact authorized source/thread/runtime via validated chunks or attachment reader without cached URLs/Blobs. Manager owns progress and irreversible cancel before finalization only. Navigation stops preview only. Offer native Reveal/Open or explicit browser handoff. Keep until exit/Clear finished. Ignore OS history.

Scroll listing only. Keep search/navigation/storage visible. Filter known kinds, default All. Distinguish names by relative parent/time/origin. Act on exact files. No totals, manual paging or bulk Process deletion. Temporary entries offer Back and confirmed owner cleanup.

## Cleanup/deletion

Scan ≤10,000 entries, list ≤200 and disclose truncation/lower bound. Confirm RWX, pin roots, reject links and verify open identity. Active/queued work or input, unreaped terminals and downloads block cleanup. Clear ordinary entries and recreate empty scratch. Hide but preserve owner/Fork markers. List historical subdirectories. Reads never create directories.

Delete settles work and stops owned terminals. Only explicit force cancels. Await Summary `ErrThreadDeleted` before settings cleanup (50/pass, bounded waits, retry next cycle). Remove files before product/child records, anchors last. Keep uploads/images until deletion releases claims subject to queue/Fork/refs. Disclose project-local state. Exclude finals/outputs. Archive never expires or deletes.

# Boundaries

Legacy tmp/task-evidence names grant nothing. Inspect/delete explicitly without guessed relocation. Logs and snapshots have separate owners.

# Evidence

[Activity](../../internal/ai/image_delivery_integration_test.go) and [browser](../../internal/envapp/ui_src/src/ui/FlowerSurface.toolFailures.browser.test.tsx) verify diagnostics. See `scratch_working_dir`, `thread_workspace`, `task_files`, `conversation_files` and isolated deepseek-flash `task_files_qualification` for placement, Fork, cleanup and restart.
