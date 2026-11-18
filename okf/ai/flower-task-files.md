---
type: AI Runtime Contract
title: Flower working files and deliverables
tags: [flower, files, tools, storage, permissions]
lifecycle: contract
reviewed_at: "2026-11-17"
---
# Summary

Every newly created Flower thread owns an independent default working directory in runtime state. Scratch retains working files across turns and is subject to explicit cleanup. Private roots confer no sibling authority and cwd only resolves paths. Files are discovered through authorized canonical results,never crawled or mirrored. Settings/upload claims publish transactionally under deletion admission; original filesystem policy remains authoritative.

# Contract

## Placement and authority

`StateDir/task-files/ThreadID/scratch` is the default process cwd and the single disposable thread workspace. Automation also advertises its retained run/attempt directories for durable workflow intermediates. New threads do not create a separate staging directory. Existing sibling `staging` files remain ordinary working files in place; no relocation changes historical paths. Ordinary chats, Tessiven, plugin creation, workflow designers/executors, children and Forks use the same host-owned placement. Create prepares the directories before publishing product settings. A complete `.workspace-owner` marker identifies the thread; `workspace_ready` distinguishes first preparation from lost or replaced storage. Missing directories, foreign markers and linked task roots fail without falling back to a project, Home or process cwd. Admission returns `THREAD_WORKSPACE_UNAVAILABLE` with localized recovery copy and the original unsent-message identity.

The optional selected project remains `ThreadSettings.WorkingDir` as the project selection; public `project_dir` exposes it separately from actual `working_dir`; there is no legacy execution-mode flag. Model context and repository rule discovery distinguish the project from cwd. Repository tools use explicit project paths or command cwd. Embedded Tessiven never inherits ordinary project preferences. Plugin source comes from live platform ownership; automation attempts/shared/outputs remain explicit workflow targets. UI project selection, recent paths and project grouping use project identity; private directory actions open temporary files directly in the conversation file panel and omit unsupported generic terminal routing.

StateDir must be absolute. Task paths resolve its real location without changing other managers' configured path identity. Production needs installed runtime assets and embedded skills, not a source checkout or a particular launch directory. Context supplies actual paths, environment variables and cleanup facts without assigning output destinations or prescribing file creation. Children get `FLOWER_SCRATCH_DIR`; inherited `FLOWER_STAGING_DIR` and `FLOWER_OUTPUT_DIR` are removed. HOME, caches and TMPDIR remain unchanged. Reject escaping links/siblings without blanket external allowlist. File presentation accepts authorized regular files outside application state or outputs of the exact bound managed automation run. Automation grants only its current run tree, never sibling runs or application databases; retained external roots still obey ordinary filesystem policy. Task working files cannot be presented as retained deliveries.

## Historical admission

Product schema 14→15 removes the obsolete execution-authority directory-mode column. Preserve project selections, request identities, execution options and canonical history. Before live service admission, prepare outstanding thread directories in indexed batches of 100 and publish readiness after complete ownership markers. Repeated startup does not revisit ready workspaces or recreate lost files. Conversation-restore staging never prepares workspaces. All executions, including retained commands and Retry, use the same thread directory; relative paths use that directory, while explicit absolute arguments remain unchanged. No project files move and no tool effect is replayed by migration.

## Fork and recovery

Fork copies all current task-root working files, including scratch and historical subdirectories, even at a historical cut; these are not filesystem snapshots. Final and project files remain shared. Ownership and Fork markers are excluded from ordinary copying and established for the new thread. Model context states the independent-copy identity, relative-path mapping and ancestor access boundary without prescribing a communication workflow. Gate source admission/cleanup,cancellably drain/reject unreaped processes. Rooted bounded copy preserves executable bits,checks identity/size/time/final tree,rejects external/hard links/special types,renames only completed private stage. Unadmitted invisible;canonical replay finishes publication without recopying edits. Source markers survive cleanup until deletion/recover context. Recheck owner before failed-copy removal. Startup/periodic50names batches skip in-flight,remove stages/marked forks lacking settings;orphan actions share gate. Retry same canonical ID/fresh copy. Nested ancestor suffix mapping,no history rewrite;ancestor cleanup preserves descendants.

## Delivery and discovery

file_present validates/hashes authorized regular files outside app state or identity-checked bound automation outputs with identity/size/mtime,cancellable;returns path/title/MIME/size/hash/time/endpoint/thread/turn/run,no move. Canonical successful results50/page,32KiB/record retain restart/Fork,no crawl/ledger. Availability checks size/mtime,not historical rehash;missing/changed/unavailable observational. Managed automation deliveries include automation_run_id/run_path, retain canonical result provenance and resolve an explicit migrated old path through the bound run owner. Reads recheck thread and run ownership; scratch cleanup never removes run outputs. Default deliveries/uploads,Process files separates temporary/tool images without retention change. Controller pages50/128byte preview through empty/search until cursor end,viewport-driven;initial sources may parallelize then serialize. Repeated cursor Retry,temporary/child preview pauses,no fullView scan. Same-owner refresh retains rows/focus/scroll,partial successes survive;scope/close abort+fence discovery/preview/download reads. Dialog bounds/keys/focus retained;query/filter/scroll on close,folder handoff closes. Env rich renderers;Desktop image/PDF/text/Markdown/opaqueHTML,other Download.

loadTaskFile validates endpoint and authority every256KiB,version/offset drift rejects,preview20MiB/download streams. Desktop exact endpoint/query/cancel;Blob memory costs remain,no original publication by read.

## Downloads and panel

Enqueue before destination in one Shell Downloads owner(Env topbar/Desktop companion). Validated chunks for task files,attachment reader for uploads/images. Retry exact original source/thread/runtime,metadata no URL/Blob. Manager owns destination/progress/cancel/error/retry/finalization. Navigation stops previews,not admitted downloads;active download blocks cleanup. Late result cannot undo cancel,finalization cannot cancel. Native Reveal/Open,browser explicit handoff;retain until Shell exit/Clear finished,no OS import.

Shared title/close/search/refresh,filters only multiple known kinds,removed choice→All. No ambiguous totals/empty headers/manual paging;delivered=file_present. Preserve same-name image identity/time. Rows origin/size/lazy thumb/exceptional state,no success badge/MIME params/IDs/absolute tooltip path;paths action-only. Phone wraps with accessible controls. Temporary view only if present,Back/preview/confirmed cleanup,Process files no blanket delete. Restore scroll/focus,active work/downloads block;failed page Retry beside data,body-only scroll,locales/loading continuity.

## Cleanup/deletion

List<=200after10000entries with truncation/lower bound. Confirmed RWX cleanup pins roots/rejects links/checks opened identity,path alone grants nothing. Canonical active/queued/input/work/unreaped terminals block. Delete settles work/stops owned terminals,force explicitly cancels. Resume settings cleanup only after Summary ErrThreadDeleted. Maintenance50settings/pass/bounded waits,advance failure/retry next cycle. Files before product/child records,anchors last. Preserve uploads/images;delete releases claims while canonical queue/fork/ref retention remains. Finals excluded,archive no deletion/TTL,disclose project-local state. Cleanup removes all ordinary task-root entries and recreates empty scratch while retaining ownership and Fork markers, so the next turn has a valid cwd. Listing hides these markers and includes ordinary root files and historical subdirectories. Read-only file access never creates missing working directories.

# Boundaries

Legacy tmp/task-evidence names prove no ownership:explicit inspect/delete only,no relocation guesses. Logs/snapshots separate.

# Evidence

scratch_working_dir and thread_workspace tests cover independent roots, arbitrary launch directories, embedded skills, actual relative file/shell execution, restart, historical authority and missing roots. Product schema tests verify migration preservation, restart idempotency and transactional failure/cancellation/panic rollback. task_files/conversation_files tests and both-host browser suites cover provenance/restart/partial reads/identity/cleanup. Opt-in real deepseek-flash task_files_qualification uses isolated unchanged config/secrets and checks explicitly requested scratch placement, cross-turn/Fork/ancestor cleanup/restart/finals.
