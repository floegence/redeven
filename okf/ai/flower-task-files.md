---
type: AI Runtime Contract
title: Flower working files and deliverables
tags: [flower, files, tools, storage, permissions]
lifecycle: contract
reviewed_at: "2026-11-22"
---
# Summary

Every newly created Flower thread owns independent scratch in runtime state. Scratch retains working files across turns and is subject to explicit cleanup. Private roots confer no sibling authority and cwd only resolves paths. Files are discovered through authorized canonical results,never crawled or mirrored. Settings/upload claims publish transactionally under deletion admission; original filesystem policy remains authoritative.

# Contract

## Placement and authority

New ordinary conversations use the selected directory for relative file paths and shell commands. Without a selection, the thread's `StateDir/task-files/ThreadID/scratch` is its cwd. In both cases `FLOWER_SCRATCH_DIR` identifies private intermediate storage; cleaning it never cleans the project. An unavailable or redirected selected cwd does not retarget relative operations. Workflow execution uses its retained attempt directory.

`ThreadSettings.WorkingDir` stores project selection; `WorkingDirBound` makes that selection the execution cwd. Rule discovery, grouping and recents retain project identity. Tessiven does not inherit ordinary project choice; plugin Source and workflow paths remain owner-bound. Create prepares scratch before publishing settings; `.workspace-owner` and `workspace_ready` distinguish first preparation from lost or foreign storage. Missing, foreign or linked scratch fails with `THREAD_WORKSPACE_UNAVAILABLE`, never project/Home/process fallback.

Resolve `StateDir` physically for task paths, without changing other owners. Production uses installed assets/embedded skills, not checkout/cwd. Report paths, variables and cleanup, not prescribed artifacts. Children get `FLOWER_SCRATCH_DIR`, never `FLOWER_STAGING_DIR` or `FLOWER_OUTPUT_DIR`; preserve Home/cache/TMPDIR. Scope rejects escaping links, sibling files/runs and DBs. `file_present` accepts authorized regular files outside app state or exact managed automation outputs, not scratch. External historical roots use ordinary policy.

## Historical admission

Product schema 14→15 removed the per-command directory-mode column; 15→16 keeps all existing settings unbound. An existing conversation, its retained commands, Retry and Fork keep their original cwd semantics, even with a selected project. No paths, files or past effects are rewritten. Before live admission, prepare outstanding scratch in indexed batches of 100; repeated startup never recreates lost storage. Restore staging does not prepare workspaces.

## Fork and recovery

Fork copies current scratch even at historical cuts; external finals/projects stay shared. Replace owner/Fork markers and map scratch-relative paths to the copy with bounded ancestor access, never rewriting history. Gate source admission/cleanup; drain or reject unreaped processes. Stage executable bits, verify identity/size/time/tree, reject escaping links, hard links and special files; publish only by complete rename. Retry the same canonical ID without recopying edits. Recheck ownership on removal. Gated 50-name sweeps skip in-flight work and reap unadmitted stages/marked Forks without settings, except the matching staged or renamed copy of a recoverable [side fork](flower-thread-fork-coordination.md#parent-scoped-membership). Cleanup retains markers and descendant files.

## Delivery and discovery

`file_present` verifies regular-file identity/size/mtime and hashes bytes cancellably without moving them. Return title/path/MIME/size/hash/time and endpoint/thread/turn/run. Discover from canonical successes (50/page, 32 KiB each) across restart/Fork, never crawl or add a ledger. Size/mtime indicate availability, not current digest. Automation adds `automation_run_id`/`run_path`; authorize exact run/thread and migrated alias. Scratch cleanup never removes run outputs.

Default to deliveries/uploads, put transient files/tool images in Process files. Page on viewport demand (50, 128-byte previews), traversing empty/search pages; repeated cursor gets Retry. Pause during child/temporary preview. Keep successful rows/query/scroll on same-owner refresh/close; fence closed/obsolete reads. Folder handoff closes. Env uses rich renderers; Desktop supports image/PDF/text/Markdown/opaque HTML or Download. `loadTaskFile` rechecks endpoint/authority each 256 KiB and rejects version/offset drift. Cap preview at 20 MiB; downloads stream, browser Blob still consumes memory.

## Downloads and panel

Shell enqueues before choosing destination. Retry the exact authorized source/thread/runtime via validated chunks or attachment reader, never cached URL/Blob. Manager owns progress/cancel/finalization; late results cannot undo cancellation, finalization cannot cancel. Navigation stops preview only. Native Reveal/Open and explicit browser handoff; retain until exit/Clear finished without importing OS history.

Scroll only the bounded listing; keep search, navigation and storage actions visible. Filter multiple known kinds, reset unavailable choice to All. Distinguish same names by relative parent/time/origin; target exact file. No totals/manual paging. Temporary entries offer Back and confirmed owner cleanup; no blanket Process files delete. Active work/downloads block cleanup; failed reads retain rows.

## Cleanup/deletion

List<=200after10000entries with truncation/lower bound. Confirmed RWX cleanup pins roots/rejects links/checks opened identity,path alone grants nothing. Canonical active/queued/input/work/unreaped terminals block. Delete settles work/stops owned terminals,force explicitly cancels. Resume settings cleanup only after Summary ErrThreadDeleted. Maintenance50settings/pass/bounded waits,advance failure/retry next cycle. Files before product/child records,anchors last. Preserve uploads/images;delete releases claims while canonical queue/fork/ref retention remains. Finals excluded,archive no deletion/TTL,disclose project-local state. Cleanup removes all ordinary task-root entries and recreates empty scratch while retaining ownership and Fork markers, so the next turn has a valid cwd. Listing hides these markers and includes ordinary root files and historical subdirectories. Read-only file access never creates missing working directories.

# Boundaries

Legacy tmp/task-evidence names prove no ownership:explicit inspect/delete only,no relocation guesses. Logs/snapshots separate.

# Evidence

scratch_working_dir and thread_workspace tests cover independent roots, arbitrary launch directories, embedded skills, actual relative file/shell execution, restart, historical authority and missing roots. Product schema tests verify migration preservation, restart idempotency and transactional failure/cancellation/panic rollback. task_files/conversation_files tests and both-host browser suites cover provenance/restart/partial reads/identity/cleanup. Opt-in real deepseek-flash task_files_qualification uses isolated unchanged config/secrets and checks explicitly requested scratch placement, cross-turn/Fork/ancestor cleanup/restart/finals.
