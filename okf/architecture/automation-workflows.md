---
type: Architecture Contract
title: Scheduled workflows and shared Flower work
tags: [automation, flower, scheduling, context, plugins]
lifecycle: contract
reviewed_at: "2026-11-22"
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

Use the claim ID as the run request ID. Recheck plan revision, publication and authority. Reconcile on owner, request, publication, scheduled time, entry, source and any retained reference. Historical runs without a recorded source require a matching timer acknowledgment. An exact lookup in the exclusive workflow store can establish `not_committed` when both run and reference are absent. Conflicting records keep the claim unresolved and occupy capacity.

## Execution and context

Trigger/task/parallel/condition/loop/wait follow the selected DAG. Nested blocks use local IDs: absent items run once, empty zero, otherwise once per stable item. Convergence ignores unselected paths, never failures. Unmet loop condition at limit fails. Bound depth, expansion, nodes, items and concurrency. Persist waits without model slot. Resume same ID/input idempotently; changed input conflicts, preserving JSON precision.

Atomically bind recovery request to owner, revision, guidance and new attempts. Exact repeat returns receipt even after later failure; changed/stale/unauthorized/canceled/exhausted requests cannot mutate. Preserve successful siblings; retire stale dependents without replaying uncertain effects. Include latest guidance and prior attempt locations even in full brief. Recheck dependencies, deadline and cancellation; guidance grants nothing.

One revision binds goal/definition/time, evidence, requirements, decisions and uncertainty. Use counts/gap IDs and bounded pages for complete evidence; format 2 reads captured files. Contributions bind attempt/read basis; changed duplicate conflicts. New requirements preserve history, invalidate stale artifacts and fence late output. Shared `ThreadModelContext.UsedAt`/`UsedByRequestID` prove use. Require canonical success and schema-valid result.

Fixed tools use one canonical Flower invocation with configured model and exact name/args. Terminal receipt can settle success despite later model failure. Atomically store full receipt in run files, bounded identity/path/outcome in context. Receipt is schema; custom schemas belong to Flower tasks. Wrong args, second call, missing/oversize or unknown result never authorize replay.

Host allocates `StateDir/apps/automation/runs/<workflow>/<timestamp>_<run>`. `inputs/` holds captured bytes/digest/time/source; `steps/<execution-node>/attempt-N/` isolates attempts. Read-only inputs/prior steps, writable current attempt, `shared/`, `outputs/`; missing roots block. Designer gets verified thread scratch only. No ambient terminal, computer or delegation. Extensions are separate effects. Capture fixed files/trees at publication or latest at admission; reject links/special files. URLs aren't source grants. Explicit publication export copies successful outputs to new run child, no overwrite, path escape, missing/replaced root or ambiguous replay. Format-0 history retains fixed reads, escaped HTML and artifacts. [Work profiles](flower-work-profiles.md) owns `agent.work`.

## Persistence and lifecycle

Lock/migrate `apps/automation/workflows.sqlite` atomically before readiness. Preserve released lineage: 1→2 grants, 2→3 revisions; 3→4 converts editable non-plugin drafts to task/block DAGs without joins, preserving template refs and fencing old grants. Retain publications, results and analysis, cancel by original ID. Review/republish converted drafts. 4→5 normalizes node arrays without changing revision/time/create hash; 5→6 adds atomic edit receipts. 6→7 removes editable `output_directory`; 7→8 retires editable format-2 working directories and fences affected new admissions until republication. Preserve old grants, runs and receipts; omit retired placement in restore/diff/undo. Current directories remain authoritative until [offline relocation](storage-ownership.md#automation-run-relocation).

8→9 indexes unfinished status transactionally with run writes for admission-order polling without reading terminal bodies. No run rewrite, content or second state in index. The native scheduler owns workflow plans and dispatch receipts. Historical claims keep their original identities across an ownership transfer. Ordinary workflow execution is independent of plugin bindings. Floret storage remains opaque. Readiness leases gate model generation. Shutdown stops scheduler, drains control, stops AI, closes stores.

# Boundaries

[Interaction](automation-interaction.md) owns canvas/references/run files/readiness/floating UI. Definitions exclude layout/viewport; drafts/offline intents confer no authority.

# Evidence

`internal/automation`, codeapp migrations/API and AI automation/flower_work tests cover control, receipts, scope, context/results, retries and unchanged unsupported stores. Real Floret/scripted-provider and renderer/readiness tests cover installed work, composition, localization, parallelism and reconnect. Isolated Desktop with copied schema-4 state reproduced empty canvas and verified repair through HTTP/storage. No paid-provider claim; Git retains run details.
