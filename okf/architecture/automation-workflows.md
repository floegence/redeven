---
type: Architecture Contract
title: Scheduled workflows and shared Flower work
tags: [automation, flower, scheduling, context, plugins]
lifecycle: contract
reviewed_at: "2026-11-22"
---
# Summary

Automation owns definitions, graphs, shared context and run files; ReDevPlugin owns durable scheduling and agent.work. Floret owns canonical admission, execution, approval and observation. Versioned grants and current caps govern all effects; no second model runtime or Tessiven business linkage is introduced.

# Contract

## Definition and authorization

Authenticate user/Environment owner. Drafts grant nothing and save via revision CAS, including zero nodes; normalize null/omitted nodes to `[]` but hash original create request. Publication requires nonempty valid DAG, effective model/reasoning pairs (independent nested overrides), authorized tools/result schema and explicit expiring grant. File attachments are fixed snapshots linked by ID as untrusted context, not executable scripts. [Definition editing](automation-definition-editing.md) owns exact reads, scoped revisions and undo.

Pin publication, purpose, time and request ID; exact retry returns receipt, changed payload conflicts. Changed drafts must publish before editor Run/enable; publication restore is an undoable draft edit only. Archive stops admission and keeps history. Republishing preserves old grants; revocation disables all versions and cancels exact work. Recheck grant/current caps before effects. Channel-free work requires retained owner/delegation, not labels/admin; Local UI retains its exact synthetic principal distinct from runtime public ID. Interactive effects need a channel. Persist no bearer, admin, Desktop or platform-model authority; background models exclude interactive sources.

Workflow Skill/MCP/Agent Plugin catalogs use `apps/automation/extensions/<workflow-id>/`. Reuse managers and reviews but isolate state/packages/credentials; no writable shared skill root. Management verifies owner and execution selects catalogs by retained binding/ancestry. Ordinary chat keeps Environment catalogs. Exact MCP tool IDs need publication authorization and enabled status at dispatch. Installed plugin analysis cannot manage them.

## Scheduling

Format 2 supports manual/schedule/event/call/completion triggers, with schema-validated input and full-permission authentication, not public webhook/browser bearer. Follow only selected reachable branches. Upstream owns interval/completion-relative/daily IANA cadence, missed/overlap policy, bounded FIFO, claims and recovery. Preview uses the same pinned-publication calculation without enabling. Pause fences future work independently of drafts; admitted work, queued input/order and unknown capacity remain. Completion capacity is one and failure normally pauses; count/stop time fence admission. Republished settings need explicit enablement.

Claim ID is run request ID. Dispatch checks plan revision/publication/authority; lost replies reconcile retained admissions, never resubmit known runs. Only absence of the exact request in exclusive workflow store proves not_committed. Error wording cannot prove retry safety; unknown effects remain unknown.

## Execution and context

Kinds: trigger/task/parallel/condition/loop/wait. Tasks use instructions or exact tools. Parallel/loop contain local-ID DAGs: absent items run once, empty zero, otherwise once per stable item. Conditions select true/false; convergence ignores unselected paths and preserves failures. Loops record iterations and fail if condition remains unmet at limit. Bound expansion/depth/nodes/items/concurrency. Persist time/event/approval waits without model slot. Same ID/input resumes idempotently; changed input conflicts, preserving exact JSON numbers.

Recovery atomically records owner-bound ID, expected revision, optional guidance and new attempts. Exact repeat returns current receipt after later failure; changed payload, stale revision, invalid grant, cancellation or exhausted attempts cannot mutate. Keep unchanged successful siblings; retire stale dependent graphs, never replay unknown effects. Latest guidance and prior attempt locations reach Flower even with full brief; inspect evidence before effects. Guidance neither widens authority nor invalidates prior success. Recheck dependencies, deadline and monotonic cancellation on admission.

One context revision binds goal/definition/time, evidence, decisions/results, requirements and uncertainty. Briefs/counts/gap IDs lead to complete bounded pages; format 2 uses captured files. Contributions bind attempt/read basis; repeated IDs reject changed content. New requirements preserve history, invalidating stale artifacts and fencing late output. Threads share context; `ThreadModelContext.UsedAt`/`UsedByRequestID` prove use. Read full evidence behind compact receipts; accept results only on canonical success and schema validation.

Fixed tools use configured model/canonical Flower with exact name/args and one retained invocation. Terminal receipt settles success even after model failure. Atomically retain full receipt in run files and bounded identity/path/turn outcome in context. Oversize/failure cannot justify replay. Receipt is output schema; custom schemas belong to Flower tasks. Wrong args, second calls, missing results or uncertainty fail closed.

Host allocates `StateDir/apps/automation/runs/<workflow>/<timestamp>_<run>`, not editable DSL or project storage. `inputs/` holds JSON/reference bytes and digest/time/source, `steps/<execution-node>/attempt-N/` isolates attempts, `shared/` and `outputs/` are explicit. Designer gets verified thread scratch only. Execution starts in its attempt directory with read-only inputs/prior steps, writable current/shared/outputs; missing roots block. No ambient terminal/computer/delegation. Extensions are separate effects. Capture selected files/trees at publication (fixed) or admission (latest); reject links/special files. URLs describe locations; designers cannot authorize sources. Optional publication export copies successful outputs to a new run child, without overwrite or uncertain replay. Use collision-safe nesting/names, reject missing/replaced roots and escape. Format-0 history retains fixed reads, escaped HTML and artifacts. [Work profiles](flower-work-profiles.md) owns `agent.work`.

## Persistence and lifecycle

Lock and migrate `apps/automation/workflows.sqlite` atomically before readiness. 1→2 retains grants; 2→3 recovers revisions; 3→4 converts editable non-plugin drafts to task/block DAGs without joins, retaining template references and fencing old grants. Keep old publications/results/analysis; cancel work by original identity. Converted drafts require review and republication. 4→5 normalizes node arrays while retaining revisions/times/request hashes. 5→6 adds atomic edit receipts; 6→7 removes only editable `output_directory`. 7→8 removes editable format-2 working directories and fences new admission to affected versions until republication. Retain publications, grants, runs and receipts; restore/diff/undo omit retired placement. Existing directories stay authoritative until [offline relocation](storage-ownership.md#automation-run-relocation). Unsupported input stays unchanged; upstream schedules/Floret are opaque. Shutdown stops scheduler, drains control, stops AI and closes stores. Readiness leases gate model generation.

8→9 indexes unfinished run membership from the stored status in the same transaction as each run write. The controller polls in admission order without parsing terminal run bodies. The index holds no run content or independent execution state; migration does not rewrite run records.

# Boundaries

[Interaction](automation-interaction.md) owns canvas/references/run files/readiness/floating UI. Definitions exclude layout/viewport; drafts/offline intents confer no authority.

# Evidence

`internal/automation`, codeapp migrations/API and AI automation/flower_work tests cover control, receipts, scope, context/results, retries and unchanged unsupported stores. Real Floret/scripted-provider and renderer/readiness tests cover installed work, composition, localization, parallelism and reconnect. Isolated Desktop with copied schema-4 state reproduced empty canvas and verified repair through HTTP/storage. No paid-provider claim; Git retains run details.
