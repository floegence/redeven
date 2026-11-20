---
type: AI Runtime Contract
title: Flower working files and deliverables
tags: [flower, files, tools, storage, permissions]
lifecycle: contract
reviewed_at: "2026-11-19"
---
# Summary

Every newly created Flower thread owns independent scratch in runtime state. Scratch retains working files across turns and is subject to explicit cleanup. Private roots confer no sibling authority and cwd only resolves paths. Files are discovered through authorized canonical results,never crawled or mirrored. Settings/upload claims publish transactionally under deletion admission; original filesystem policy remains authoritative.

# Contract

## Placement and authority

`StateDir/task-files/ThreadID/scratch` is the default cwd and disposable workspace for every Flower profile, child and Fork. Workflow execution uses its retained attempt directory. Create prepares before publishing settings; a complete `.workspace-owner` identifies the thread and `workspace_ready` distinguishes first prepare from lost/replaced storage. Missing, foreign or linked roots fail with localized `THREAD_WORKSPACE_UNAVAILABLE` and exact unsent identity, never project/Home/process fallback. Old `staging` entries stay in place as ordinary files; no new staging directory.

`ThreadSettings.WorkingDir` stores selected project (`project_dir`), distinct from actual `working_dir`; no legacy mode flag. Rule discovery, grouping and recents use project identity. Tools use explicit project paths or command cwd. Tessiven does not inherit ordinary project choice; plugin Source and workflow paths remain separate owner-bound targets. Private directory actions use the conversation file panel, not generic terminal navigation.

Resolve `StateDir` physically for task paths, without changing other owners. Production uses installed assets/embedded skills, not checkout/cwd. Report paths, variables and cleanup, not prescribed artifacts. Children get `FLOWER_SCRATCH_DIR`, never `FLOWER_STAGING_DIR` or `FLOWER_OUTPUT_DIR`; preserve Home/cache/TMPDIR. Scope rejects escaping links, sibling files/runs and DBs. `file_present` accepts authorized regular files outside app state or exact managed automation outputs, not scratch. External historical roots use ordinary policy.

## Historical admission

Product schema 14→15 removes the obsolete execution-authority directory-mode column. Preserve project selections, request identities, execution options and canonical history. Before live service admission, prepare outstanding thread directories in indexed batches of 100 and publish readiness after complete ownership markers. Repeated startup does not revisit ready workspaces or recreate lost files. Conversation-restore staging never prepares workspaces. All executions, including retained commands and Retry, use the same thread directory; relative paths use that directory, while explicit absolute arguments remain unchanged. No project files move and no tool effect is replayed by migration.

## Fork and recovery

Fork copies current task files even at historical cuts; external finals/projects stay shared. Replace owner/Fork markers and map relative paths to the new copy with bounded ancestor access, never rewriting history. Gate source admission/cleanup; drain or reject unreaped processes. Staged copy preserves executable bits, verifies identity/size/time/tree and rejects escaping links, hard links and special files. Publish by rename only when complete. Canonical retry uses the same ID without recopying edits. Recheck ownership on removal; gated 50-name maintenance batches skip in-flight work and reap unadmitted stages/marked Forks without settings. Cleanup retains markers and descendant files.

## Delivery and discovery

`file_present` cancellably validates identity/size/mtime and hashes bytes; returns path/title/MIME/size/hash/time and endpoint/thread/turn/run, without moving them. Canonical success records page 50 at 32 KiB each, surviving restart/Fork without a crawl or extra ledger. Size/mtime report availability, not current hashes. Automation adds `automation_run_id`/`run_path`; resolve exact migrated aliases through the run owner and recheck thread/run access. Scratch cleanup cannot remove run outputs.

Show deliveries/uploads by default; Process files holds temporary files/tool images. Viewport-driven paging (50/page, 128-byte previews) crosses empty/search pages and serializes after initial independent reads; repeated cursor offers Retry. Temporary/child preview pauses discovery; never scan full View. Same-owner refresh retains partial successes and interaction state; close/scope change fences reads. Keep geometry/search/filter/scroll on close; folder handoff closes. Env uses rich renderers, Desktop image/PDF/text/Markdown/opaque HTML or Download. `loadTaskFile` checks endpoint/authority each 256 KiB and rejects version/offset drift; preview caps at 20 MiB. Downloads stream; browser Blob costs memory. Reads publish no original.

## Downloads and panel

One Shell Downloads owner enqueues before destination. Use validated chunks or the scoped attachment reader; Retry exact original source/thread/runtime, never retained URL/Blob. Manager owns progress, destination, cancel/failure/finalization; late results cannot undo cancel and finalizing cannot cancel. Navigation stops preview, not download. Native Reveal/Open and explicit browser handoff; retain until exit/Clear finished, no OS history import.

One title/close/search/refresh; filter only multiple known kinds and reset removed choice to All. Keep same-name identity/time; show origin/size/thumb and exceptions without IDs or full paths. Only body scrolls; wrap on phones. No totals/manual paging. Temporary files get Back and confirmed cleanup when present; no blanket Process files delete. Work/downloads block cleanup; Retry retains rows.

The file dialog fits short listings and caps long ones independently of screen height. Only the list scrolls; navigation and the storage footer stay visible. Temporary entries lead with the filename, retain the relative parent to distinguish duplicates and align sizes separately. Narrow lists stack the relative parent under the name; preview and download still target the exact original file.

## Cleanup/deletion

List<=200after10000entries with truncation/lower bound. Confirmed RWX cleanup pins roots/rejects links/checks opened identity,path alone grants nothing. Canonical active/queued/input/work/unreaped terminals block. Delete settles work/stops owned terminals,force explicitly cancels. Resume settings cleanup only after Summary ErrThreadDeleted. Maintenance50settings/pass/bounded waits,advance failure/retry next cycle. Files before product/child records,anchors last. Preserve uploads/images;delete releases claims while canonical queue/fork/ref retention remains. Finals excluded,archive no deletion/TTL,disclose project-local state. Cleanup removes all ordinary task-root entries and recreates empty scratch while retaining ownership and Fork markers, so the next turn has a valid cwd. Listing hides these markers and includes ordinary root files and historical subdirectories. Read-only file access never creates missing working directories.

# Boundaries

Legacy tmp/task-evidence names prove no ownership:explicit inspect/delete only,no relocation guesses. Logs/snapshots separate.

# Evidence

scratch_working_dir and thread_workspace tests cover independent roots, arbitrary launch directories, embedded skills, actual relative file/shell execution, restart, historical authority and missing roots. Product schema tests verify migration preservation, restart idempotency and transactional failure/cancellation/panic rollback. task_files/conversation_files tests and both-host browser suites cover provenance/restart/partial reads/identity/cleanup. Opt-in real deepseek-flash task_files_qualification uses isolated unchanged config/secrets and checks explicitly requested scratch placement, cross-turn/Fork/ancestor cleanup/restart/finals.
