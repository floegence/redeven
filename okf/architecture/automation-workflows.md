---
type: Architecture Contract
title: Scheduled workflows and shared Redi work
tags: [automation, flower, scheduling, context, plugins]
lifecycle: contract
reviewed_at: "2026-12-15"
---
# Summary

Automation owns definitions, schedules, evidence and files. Floret owns execution, approval and observation. Plugins use [agent.work](flower-work-profiles.md). Bind drafts and schedules to a verified personal owner and Environment. Recheck grants and capabilities before effects.

# Contract

## Definition and authorization

Separate public logins, native owners and routed publisher user/app/Runtime. Cloud effects require original live member, level, issuer, key and binding generation. Local grants survive disconnect under current caps. Restored owners locate data only. Require channel for interaction, retained ownership/delegation otherwise. Labels, admin and public Runtime ID cannot identify local owners. Never store bearer, admin, Desktop or platform-model authority.

Hash [draft](automation-definition-editing.md) creation before normalizing absent/null nodes to `[]`. Publish nonempty valid DAGs with background models/reasoning (including overrides), tools, result schemas and explicit expiring grant. Bind request ID, publication, purpose and time. Replay exact receipts. Publish before editor Run or enablement. Republish keeps grants. Revoke across versions and cancel exact work.

Isolate owner Skills, MCP, plugins, packages and credentials in `apps/automation/extensions/<workflow-id>/`. Reuse managers and review. Resolve by binding/ancestry. Require exact MCP grant and live enablement. Installed analysis cannot manage extensions. Chat uses Environment catalog.

## Scheduling

Format 2 manual, schedule, event, call and completion triggers require authenticated full permission and schema-valid input. No public webhook or browser bearer. Run only selected reachable branches. Passively preview pinned interval, IANA daily or completion cadence. Enable per publication. Keep missed policy on resume, queue/next date on repeat.

Weekly uses ISO weekday (Monday 1), IANA zone and local hour/minute. Choose first repeated minute or first valid minute after gap that day. Retain Project namespace and ID. Recheck membership before admission.

Commit occurrence, admission and next date together. Bind occurrence ID to request, owner, publication, time, entry, source and reference. Missing historical sources need matching ACK. Pause and atomic archive block admissions, keeping history, admitted work and bounded FIFO. Retries rejoin last with same ID. Deadlines start at admission. Use minimum active/effective/head capacity across versions. Unknown claims hold slots. Completion runs singly and normally pauses on failure. Honor overlap, missed policy, count and stop time.

## Execution and context

Scope IDs locally. Run once without items, never with `[]`, otherwise per stable item. Bound depth, expansion, nodes, items and concurrency. Joins skip unselected paths. Keep failures and fail unmet loop limits. Persist waits without model slots. Replay identical resume ID/input only. Preserve numeric precision.

Commit recovery request, owner, revision, guidance and attempts together. Return exact receipts despite later errors. Reject changed, stale, unauthorized, canceled or exhausted requests. Keep successful siblings and confirmed effects. Retire stale dependents. Recheck dependencies, deadline, cancellation and call IDs. Uncertain effects retain slots through cancel without replay. Reserve brief space for latest guidance and prior locations. Guidance grants nothing.

Admit goal and requirements once per attempt. Signal relevant revisions. Require canonical success and schema-valid results with producer, item path, iteration, attempt and basis. Propagate scoped requirements through dependencies, enclosing summaries and evidence reads.

Page a frozen body-free index with withdrawals in deltas. Read bodies, inputs, items or materials by UTF-8 offset including deep origins. Bound serialized replies to 8 KiB default, 24 KiB max. Reject oversized mandatory text before dispatch. Cap evidence at 128 MiB including inputs, submissions and superseded notes. Limit user/model contributions to 2,000. Reserve settlement/cancellation space.

Fixed tools require one canonical Redi call with exact model, name and args. Terminal receipts survive model failure. Commit full receipt in run files with bounded ID, path and outcome in context. Reserve custom schemas for Redi tasks. Never replay mismatched, duplicate, missing, oversized or unknown results.

Under `StateDir/apps/automation/runs/<workflow>/<timestamp>_<run>` write only `steps/<execution-node>/<attempt-id>/`, `shared/` and `outputs/`. Item numbers repeat. Retain historical `attempt-N/` paths. Require existing roots. Prior steps and `inputs/` are read-only. Designer writes verified thread scratch only. No ambient terminal, computer or delegation. Extensions are separate effects.

Snapshot attachments by ID at publication (fixed) or admission (latest). Record bytes, digest, time and source. Reject links/special files. URLs grant nothing. Rename inputs atomically. Verify tree digest after interrupted readiness. Bind export directory identity on new grants only. Verify digest in new run child. Never overwrite or replay interrupted exports. Keep format-0 reads, escaped HTML and artifacts.

## Persistence and lifecycle

Lock and atomically migrate `apps/automation/workflows.sqlite` before readiness. See [schema history](database-schema-migrations.md) for v2–3. v4 converts editable non-plugin drafts to join-free task/block DAGs retaining template refs and fencing grants. v5 normalizes nodes preserving revisions, times and create hashes. v6 adds edit receipts. v7–8 retire editable output and format-2 working directories. Review and republish conversions before admission. Keep published templates, grants, results, analysis, cancellation IDs and receipt hashes. Omit retired paths from restore/diff/undo. Honor directories until [offline relocation](storage-ownership.md#automation-run-relocation).

v9 indexes unfinished runs. v10 unifies plans/receipts. Split headers, attempts, inputs, expanded instances, evidence, artifacts and recovery requests. Reuse templates/items/bodies. Write deltas, verify against originals. Keep Floret opaque. Gate generation on readiness. Stop scheduling, drain control and stop AI before storage closes.

# Boundaries

[Interaction](automation-interaction.md) owns layout and viewport outside definitions. Drafts and offline intents grant nothing. No separate model runtime or Tessiven linkage.

# Evidence

See `internal/automation`, migration, API, renderer and readiness tests. Opt-in AI/codeapp covers publication, files, shared context, RSS and network failures. `TestScheduleHistoryAcrossRestart` uses SQLite and a synthetic clock.
