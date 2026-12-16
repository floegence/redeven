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

Scope drafts and schedules to verified personal owner and Environment. Separate public logins and preserve native local ownership. Store routed publisher user, app and Runtime separately. Cloud effects require original live member, level, issuer, key and binding generation. Local grants survive disconnect under current caps. A restored owner locates data only. Channel-free work requires retained ownership/delegation. Labels, admin status and public Runtime ID cannot replace local identity. Interactive work requires a channel. Never persist bearer, admin, Desktop or platform-model authority.

[Drafts](automation-definition-editing.md) allow zero nodes. Normalize missing/null nodes to `[]` after hashing original create input. Publish a valid nonempty DAG with supported background models and reasoning (including nested overrides), tools, result schemas and explicit expiring grant. Bind request ID, publication, purpose and time. Replay exact receipts only. Publish changes before editor Run or enablement. Restore changes only the draft. Republish retains earlier grants. Revoke all versions and cancel exact work. Recheck grants and caps before effects.

Isolate owner-managed Skills, MCP, plugins, packages and credentials under `apps/automation/extensions/<workflow-id>/`. Reuse managers and review. Resolve execution by binding/ancestry. Require exact MCP grant and live enablement. Installed analysis cannot manage extensions. Chat uses the Environment catalog.

## Scheduling

Format 2 requires authenticated full permission and schema-valid input for manual, schedule, event, call and completion triggers. No public webhook or browser bearer. Run reachable selected branches only. Preview the pinned interval, IANA daily or completion cadence without enabling. Enable against the publication, retain missed policy on resume and preserve next date and queue on repeat. Require explicit enablement for new versions.
Weekly cadence uses ISO weekday (Monday 1), local hour and minute, and an IANA zone. Pick the first repeated minute or first valid minute after a gap on that date. Project plans retain namespace and Project ID; recheck active membership before admission.

Commit occurrence, admission and next date together. Match occurrence ID to request, owner, publication, time, entry, source and reference. Historical missing sources require matching acknowledgment. Pause and atomic archive stop future admission while preserving history, admitted work and bounded FIFO. Retries rejoin last with original run ID. Start deadlines on admission. Apply the lowest active, effective and head capacity across versions. Unknown claims occupy slots. Completion capacity is one and failure normally pauses. Honor overlap, missed policy, count and stop time.

## Execution and context

Nested blocks have local IDs. Run once without items, zero times with `[]`, otherwise once per stable item. Bound depth, expansion, nodes, items and concurrency. Ignore unselected paths at joins, retain failures and fail unmet loop limits. Persist waits without model slots. Same resume ID/input is idempotent. Reject changed input and preserve JSON precision.

Commit recovery request, owner, revision, guidance and attempts together. Exact repeats return receipts even after later failures. Reject changed, stale, unauthorized, canceled or exhausted requests. Keep successful siblings, retire stale dependents and preserve confirmed effects. Recheck dependencies, deadline, cancellation and original invocation identities. Never replay uncertain effects. They retain capacity through cancellation. Reserve brief space for latest guidance and previous locations. Guidance grants nothing.

Admit goal and requirements once per attempt. Signal relevant changes by revision. Require canonical success and schema-valid results with producer, item path, iteration, attempt and basis. Propagate scoped requirements through dependencies, enclosing summaries and evidence body reads.

Page a body-free index through a frozen revision, including withdrawals in deltas. Read selected bodies, inputs, items or materials by UTF-8 offset. Include deep origins in bodies when needed. Budget serialized responses at 8 KiB by default, 24 KiB maximum. Reject oversized mandatory text before dispatch. Bound evidence to 128 MiB including inputs, submissions and superseded notes, with 2,000 user/model contributions and space reserved for settlement and cancellation.

Fixed tools permit one canonical Flower invocation with exact model, name and arguments. A terminal receipt can settle despite later model failure. Atomically retain full receipt in run files and bounded identity, path and outcome in context. Custom schemas belong to Flower tasks. Mismatch, repetition, missing, oversized or unknown results never authorize replay.

Under `StateDir/apps/automation/runs/<workflow>/<timestamp>_<run>`, write only `steps/<execution-node>/<attempt-id>/`, `shared/` and `outputs/`. Item numbers repeat. Keep recorded historical `attempt-N/` paths. Require existing roots. Prior steps and `inputs/` are read-only. Designer writes verified thread scratch only. No ambient terminal, computer or delegation. Extensions are separate effects.

Snapshot untrusted attachments by ID, fixed at publication or latest at admission. Record bytes, digest, time and source. Reject links and special files. URLs confer no access. Rename prepared inputs atomically and verify the tree digest on interrupted readiness. Pin export directory identity for new grants only. Verify digest in a new run child. Never overwrite or replay interrupted exports. Preserve format-0 reads, escaped HTML and artifacts.

## Persistence and lifecycle

Lock and migrate `apps/automation/workflows.sqlite` atomically before readiness. [Schema history](database-schema-migrations.md) covers grants (2) and published revisions (3). Version 4 converts editable non-plugin drafts to task/block DAGs without joins, retaining template references and fencing old grants. Version 5 normalizes node arrays without changing revisions, timestamps or create hashes. Version 6 adds atomic edit receipts. Versions 7 and 8 retire editable output and format-2 working directories and fence affected new admissions until republication. Version 9 indexes unfinished runs. Review and republish converted drafts. Preserve published templates, prior grants, results, analysis, original cancellation identities and receipt hashes. Omit retired paths on restore, diff and undo. Existing directories remain authoritative until [offline relocation](storage-ownership.md#automation-run-relocation).

Version 10 unifies plans and receipts and splits run headers, attempts, inputs, expanded instances, evidence, artifacts and recovery requests. Reuse templates, item data and result bodies. Write changed records only. Verify against original runs. Keep Floret storage opaque. Gate generation on readiness. Stop scheduling, drain control and stop AI before closing storage.

# Boundaries

[Interaction](automation-interaction.md) owns layout and viewport outside definitions. Drafts and offline intents grant nothing. No separate model runtime or Tessiven business linkage.

# Evidence

See `internal/automation` and host migration, API, renderer and readiness tests. Opt-in AI and codeapp qualification covers publication of edited drafts, file reopening, shared context, real RSS and controlled network failures. `TestScheduleHistoryAcrossRestart` advances a synthetic clock over SQLite.
