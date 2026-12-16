---
type: Architecture Contract
title: Scheduled workflows and shared Flower work
tags: [automation, flower, scheduling, context, plugins]
lifecycle: contract
reviewed_at: "2026-12-15"
---
# Summary

Automation owns workflow definitions, scheduling, shared evidence and files. Floret owns canonical execution, approval and observation. Versioned grants and current permissions govern effects. The optional plugin adapter consumes [agent.work](flower-work-profiles.md).

# Contract

## Definition and authorization

Bind drafts and schedules to verified personal owner and Environment. Separate public logins, native local owners and routed publisher user, app and Runtime. Cloud effects need original live member, level, issuer, key and binding generation. Local grants survive disconnect under current caps. Restored owners locate data only. Require a channel for interaction and retained ownership/delegation otherwise. Labels, admin and public Runtime ID cannot identify local owners. Never persist bearer, admin, Desktop or platform-model authority.

[Drafts](automation-definition-editing.md) allow zero nodes. Hash original create input before normalizing absent/null nodes to `[]`. Publish nonempty valid DAGs with background-capable models/reasoning (including nested overrides), tools, result schemas and explicit expiring grant. Bind request ID, publication, purpose and time. Replay exact receipts only. Publish edits before editor Run or enablement. Restore draft only. Republish preserves prior grants. Revocation covers all versions and cancels exact work. Recheck grants/caps before effects.

Isolate owner-managed Skills, MCP, plugins, packages and credentials under `apps/automation/extensions/<workflow-id>/`. Reuse managers and review. Resolve execution by binding/ancestry. Require exact MCP grant and live enablement. Installed analysis cannot manage extensions. Chat uses the Environment catalog.

## Scheduling

Format 2 manual, schedule, event, call and completion triggers require authenticated full permission and schema-valid input. No public webhook or browser bearer. Run selected reachable branches only. Preview pinned interval, IANA daily or completion cadence passively. Enable per publication. Preserve missed policy on resume and queue/next date on repeat.
Weekly uses ISO weekday (Monday 1), IANA zone and local hour/minute. Choose first repeated minute or first valid minute after gap that day. Keep Project namespace and ID. Recheck active membership before admission.

Commit occurrence, admission and next date together. Match occurrence ID to request, owner, publication, time, entry, source and reference. Historical missing sources require matching acknowledgment. Pause and atomic archive stop future admission while preserving history, admitted work and bounded FIFO. Retries rejoin last with original run ID. Start deadlines on admission. Apply the lowest active, effective and head capacity across versions. Unknown claims occupy slots. Completion capacity is one and failure normally pauses. Honor overlap, missed policy, count and stop time.

## Execution and context

Scope IDs locally. Run once without items, zero times with `[]`, otherwise per stable item. Bound depth, expansion, nodes, items and concurrency. Joins skip unselected paths. Retain failures and fail unmet loop limits. Persist waits without model slots. Replay identical resume ID/input only. Preserve numeric precision.

Commit recovery request, owner, revision, guidance and attempts together. Return exact receipts despite later failures. Reject changed, stale, unauthorized, canceled or exhausted requests. Keep successful siblings and confirmed effects. Retire stale dependents. Recheck dependencies, deadline, cancellation and invocation IDs. Uncertain effects retain capacity through cancellation without replay. Reserve brief space for latest guidance and prior locations. Guidance grants nothing.

Admit goal and requirements once per attempt. Signal relevant changes by revision. Require canonical success and schema-valid results with producer, item path, iteration, attempt and basis. Propagate scoped requirements through dependencies, enclosing summaries and evidence body reads.

Page a body-free index at frozen revision with withdrawals in deltas. Read selected bodies, inputs, items or materials by UTF-8 offset including deep origins as needed. Budget serialized replies at 8 KiB default, 24 KiB max. Reject oversized mandatory text before dispatch. Cap evidence at 128 MiB including inputs, submissions and superseded notes. Limit user/model contributions to 2,000. Reserve settlement and cancellation space.

Fixed tools permit one canonical Flower invocation with exact model, name and arguments. A terminal receipt can settle despite later model failure. Atomically retain full receipt in run files and bounded identity, path and outcome in context. Custom schemas belong to Flower tasks. Mismatch, repetition, missing, oversized or unknown results never authorize replay.

Under `StateDir/apps/automation/runs/<workflow>/<timestamp>_<run>`, write only `steps/<execution-node>/<attempt-id>/`, `shared/` and `outputs/`. Item numbers repeat. Keep recorded historical `attempt-N/` paths. Require existing roots. Prior steps and `inputs/` are read-only. Designer writes verified thread scratch only. No ambient terminal, computer or delegation. Extensions are separate effects.

Snapshot untrusted attachments by ID, fixed at publication or latest at admission. Record bytes, digest, time and source. Reject links and special files. URLs confer no access. Rename prepared inputs atomically and verify the tree digest on interrupted readiness. Pin export directory identity for new grants only. Verify digest in a new run child. Never overwrite or replay interrupted exports. Preserve format-0 reads, escaped HTML and artifacts.

## Persistence and lifecycle

Lock and atomically migrate `apps/automation/workflows.sqlite` before readiness. [Schema history](database-schema-migrations.md) covers grants (2) and published revisions (3). v4 converts editable non-plugin drafts to join-free task/block DAGs retaining template refs and fencing old grants. v5 normalizes node arrays preserving revisions, times and create hashes. v6 adds atomic edit receipts. v7–8 retire editable output and format-2 working directories. Review and republish converted drafts before affected admissions. Retain published templates, grants, results, analysis, original cancellation IDs and receipt hashes. Exclude retired paths from restore, diff and undo. Honor existing directories until [offline relocation](storage-ownership.md#automation-run-relocation).

v9 indexes unfinished runs. v10 unifies plans and receipts. Split run headers, attempts, inputs, expanded instances, evidence, artifacts and recovery requests. Reuse templates, item data and result bodies. Write deltas only. Verify against original runs. Keep Floret stores opaque. Gate generation on readiness. Stop scheduling, drain control and stop AI before storage closes.

# Boundaries

[Interaction](automation-interaction.md) owns layout and viewport outside definitions. Drafts and offline intents grant nothing. No separate model runtime or Tessiven business linkage.

# Evidence

See `internal/automation` and host migration, API, renderer and readiness tests. Opt-in AI and codeapp qualification covers publication of edited drafts, file reopening, shared context, real RSS and controlled network failures. `TestScheduleHistoryAcrossRestart` advances a synthetic clock over SQLite.
