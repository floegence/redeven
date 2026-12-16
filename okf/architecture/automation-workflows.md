---
type: Architecture Contract
title: Scheduled workflows and shared Flower work
tags: [automation, flower, scheduling, context, plugins]
lifecycle: contract
reviewed_at: "2026-12-15"
---
# Summary

Redeven Automation owns definitions, graphs, durable scheduling, shared context and run files. The optional plugin adapter consumes the published `agent.work` contract. Floret owns canonical admission, execution, approval and observation. Versioned grants and current caps govern all effects; no second model runtime or Tessiven business linkage is introduced.

# Contract

## Definition and authorization

Private workflows use the verified personal owner. Independent public logins have separate drafts and schedules. The verified native host retains its original local workflows. Routed publications retain the publisher's user, app and Runtime separately from the workflow owner. Cloud effects require the original live member, permission level, issuer, key and binding generation. Local versioned grants can continue after disconnection under current host caps. A restored owner locates data and cannot publish a grant.

Authenticate user/Environment owner. Draft save uses revision CAS, even zero nodes; normalize omitted/null nodes to `[]` but hash original create request. Publication needs nonempty valid DAG, supported effective model/reasoning (independent nested overrides), authorized tools/result schema and explicit expiring grant. Attachments are untrusted fixed snapshots by ID. See [definition editing](automation-definition-editing.md) for scoped revisions/undo.

Bind publication/purpose/time/request ID. Exact retry returns receipt, changed payload conflicts. Publish changed drafts before editor Run/enable. Restore edits draft only; archive stops admission, preserves history. Republish preserves old grants; revoke disables all versions and cancels exact work. Recheck current caps/grant before effects. Channel-free work needs retained owner/delegation, never labels/admin; Local UI synthetic principal differs from public Runtime ID. Interactive effects need channel. No persisted bearer, admin, Desktop or platform-model authority; exclude interactive-only background models.

Isolate workflow Skills/MCP/Agent Plugins in `apps/automation/extensions/<workflow-id>/`, including packages/credentials. Reuse managers/review, never a shared writable skill root. Management checks owner; execution resolves retained binding/ancestry. Ordinary chat uses Environment catalog. Exact MCP ID needs publication grant and enablement at dispatch. Installed analysis cannot manage extensions.

## Scheduling

Format 2 manual/schedule/event/call/completion triggers require schema-valid input and full-permission authentication, not public webhook/browser bearer. Follow reachable selected branches only. Automation owns interval/completion-relative/daily IANA cadence, missed/overlap, bounded FIFO, claims and recovery. Preview same pinned calculation without enablement. Pause fences future work, not admitted work/queue order/unknown capacity. Completion has capacity one, failure normally pauses. Enforce count/stop time; republished settings require explicit enable.

Enabling a timed trigger requires a durable plan pinned to the requested publication. The trigger toggle uses the published cadence and retains the plan's missed policy on resume. Repeating an enable for the active version preserves its next occurrence and queue.

A plan lives in the workflow database. A due occurrence, its admission and the next date commit together. Its ID is the run request ID. Match owner, publication, scheduled time, entry, source and reference. Historical runs missing source require matching acknowledgment. Unresolved claims consume capacity. Retries join FIFO at the tail with their original run ID. Start the deadline on admission. Enforce the lowest active, effective and head capacity across versions. Archiving pauses future triggers atomically and preserves admitted work, including the queue.

## Execution and context

Trigger/task/parallel/condition/loop/wait follow the selected DAG. Nested blocks use local IDs: absent items run once, empty zero, otherwise once per stable item. Convergence ignores unselected paths, never failures. Unmet loop condition at limit fails. Bound depth, expansion, nodes, items and concurrency. Persist waits without model slot. Resume same ID/input idempotently; changed input conflicts, preserving JSON precision.

Atomically bind recovery request to owner, revision, guidance and new attempts. Exact repeat returns receipt even after later failure; changed/stale/unauthorized/canceled/exhausted requests cannot mutate. Preserve successful siblings; retire stale dependents without replaying uncertain effects. Include latest guidance and prior attempt locations even in full brief. Recheck dependencies, deadline and cancellation; guidance grants nothing.

An attempt admits its goal and applicable requirements once. Dynamic context signals relevant changes by revision. Require canonical success and schema-valid results. Record the actual producer, item path, iteration, attempt and basis of each result. Scoped requirements reach dependents, enclosing summaries and consumers of evidence bodies. Preserve confirmed attempts even when their results become stale. Check original invocation identities before any recovery. An uncertain effect keeps its slot through cancellation.

Read evidence by revision and offset. Index pages omit input and result bodies. Fetch specific bodies, input, item or material as UTF-8 fragments. Budget the complete JSON response (8 KiB default, 24 KiB maximum). A frozen upper revision excludes later updates. Incremental reads include withdrawals. Reject oversized mandatory text before sending. A deep origin can move to the body. Bound new evidence to 128 MiB including prior inputs, submissions and superseded notes, with at most 2,000 user or model contributions. Preserve room for settlement and cancellation.

Fixed tools use one canonical Flower invocation with configured model and exact name/args. Terminal receipt can settle success despite later model failure. Atomically store full receipt in run files, bounded identity/path/outcome in context. Receipt is schema; custom schemas belong to Flower tasks. Wrong args, second call, missing/oversize or unknown result never authorize replay.

Host allocates `StateDir/apps/automation/runs/<workflow>/<timestamp>_<run>`. `inputs/` holds captured bytes/digest/time/source. Use `steps/<execution-node>/<attempt-id>/` for new attempts. Item-local numbers can repeat. Retained threads keep their recorded `attempt-N/` path. Read-only inputs/prior steps, writable current attempt, `shared/`, `outputs/`; missing roots block. Designer gets verified thread scratch only. No ambient terminal, computer or delegation. Extensions are separate effects. Capture fixed files/trees at publication or latest at admission; reject links/special files. Publish prepared inputs by directory rename and verify the tree digest after an interrupted readiness commit. URLs grant no access. Pin the export directory identity for new grants. Earlier grants retain their original path semantics. Verify the output digest against a new run child. Never overwrite files or replay an interrupted export. Format-0 history retains fixed reads, escaped HTML and artifacts. [Work profiles](flower-work-profiles.md) owns `agent.work`.

## Persistence and lifecycle

Lock/migrate `apps/automation/workflows.sqlite` atomically before readiness. Preserve released lineage: 1→2 grants, 2→3 revisions; 3→4 converts editable non-plugin drafts to task/block DAGs without joins, preserving template refs and fencing old grants. Retain publications, results and analysis, cancel by original ID. Review/republish converted drafts. 4→5 normalizes node arrays without changing revision/time/create hash; 5→6 adds atomic edit receipts. 6→7 removes editable `output_directory`; 7→8 retires editable format-2 working directories and fences affected new admissions until republication. Preserve old grants, runs and receipts; omit retired placement in restore/diff/undo. Current directories remain authoritative until [offline relocation](storage-ownership.md#automation-run-relocation).

8→9 indexes unfinished runs. 9→10 moves plans and receipts into the same database and splits run headers from attempts, inputs, expanded instances, evidence, artifacts and recovery requests. Reuse publication templates, item data and result bodies. Write changed records only. Check migration against original runs. See [schema migrations](database-schema-migrations.md). Floret storage remains opaque. Readiness gates generation. Shutdown stops scheduling, drains control and stops AI before closing storage.

# Boundaries

[Interaction](automation-interaction.md) owns canvas/references/run files/readiness/floating UI. Definitions exclude layout/viewport; drafts/offline intents confer no authority.

# Evidence

`internal/automation`, codeapp migrations/API and AI automation/flower_work tests cover control, receipts, scope, context/results, retries and unchanged unsupported stores. Real Floret/scripted-provider and renderer/readiness tests cover installed work, composition, localization, parallelism and reconnect. Isolated Desktop with copied schema-4 state reproduced empty canvas and verified repair through HTTP/storage. No paid-provider claim; Git retains run details.
