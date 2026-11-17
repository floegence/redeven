---
type: Architecture Contract
title: Scheduled workflows and shared Flower work
tags: [automation, flower, scheduling, context, plugins]
lifecycle: contract
reviewed_at: "2026-11-17"
---
# Summary

Automation owns definitions, graphs, shared context and run files; ReDevPlugin owns durable scheduling and agent.work. Floret owns canonical admission, execution, approval and observation. Versioned grants and current caps govern all effects; no second model runtime or Tessiven business linkage is introduced.

# Contract

## Definition and authorization

Owner derives from authenticated user/Environment, never fields. Drafts grant nothing and save through revision CAS, including zero-node canvases. Omitted/null nodes normalize to `[]` while creation identity hashes the original request. Publication requires valid nonempty DAG/model/directory/tools/result schemas and explicit expiring grant. Republishing preserves old run grants; revoke disables all versions. Designer schema, outline and revision-pinned field reads expose exact requirements and current issues. [Incremental editing](automation-definition-editing.md) owns scoped mutations, atomic receipts, precise review and undo. Resolve returned issues before claiming ready. Explicit reads never use generic head/tail previews.

Runs pin publication/purpose/scheduled time/request identity. Identical retries return receipt, changed payload conflicts; reads grant no effects. Changed drafts require publication before the editor Run/enable actions. Version history reads owner-scoped immutable publications; restoring a format-2 publication creates a guarded, undoable draft edit using existing receipts and requires explicit republication. Explicit runtime requests and already admitted work remain pinned to their requested publications. Archive retains history and stops admission. Before admission/effects reconstruct authority from grant and current caps. Channel-free work requires owner-bound thread/current delegation, not automation labels. Local UI retains exact synthetic user/environment/namespace/app principal, distinct from Runtime public ID; background admission carries no channel/admin authority and rechecks expiry/revocation/caps. Interactive effects still require channels. Persist no bearer/admin/platform-model/Desktop authority; background models exclude interactive sources. Revocation fences effects and requests canonical cancellation.

## Scheduling

Format 2 supports manual/schedule/event/call/completion triggers; only selected reachable branch runs. Published input schema validates invocation/default scheduled input. Invoke through existing full-permission authentication, not public webhook/browser bearer. Upstream owns interval/completion-relative/daily IANA cadence, missed/overlap policies, bounded FIFO queue, claims/recovery; plans pin immutable publications and Preview uses identical calculation without enabling. Pause affects future scheduling independently of unsaved drafts and retains admitted work. Unknown/unresolved runs consume capacity; queued input/order persist. Completion capacity is one and failure pauses unless explicitly configured otherwise; count/stop-time limits fence future admission. Republished settings need explicit enablement.

Claim ID is run request ID. Dispatch checks plan revision/publication/authority; lost replies reconcile retained admissions, never resubmit known runs. Only absence of the exact request in exclusive workflow store proves not_committed. Error wording cannot prove retry safety; unknown effects remain unknown.

## Execution and context

Six authoring kinds: trigger/task/parallel/condition/loop/wait. Tasks carry instructions or exact authorized tools. Parallel/loop contain local-ID DAGs; absent item list runs once, explicit empty list zero times, otherwise complete subgraph per stable item. Conditions have true/false exits; convergence ignores unselected paths, preserves failures. Loops retain iterations and stop condition/count; unmet condition at limit fails. Bound depth/nodes/items/concurrency/expansion. Persist time/event/approval waits without model slot. Resume same ID/input is idempotent, changed input conflicts; comparisons/identity preserve nested JSON number precision. Retry retains unchanged successful siblings, retires stale dependent child graphs, never replays unknown effects. Admission rechecks cancel/deadline/dependencies; cancellation remains monotonic through authorization.

One context revision spans goal/pinned definition/time/findings/decisions/results/requirements/uncertainty. Bounded briefs point to paged contributions/materials; format-2 config lives in captured files. Control receipts contain counts/gap IDs, original task evidence stays in pages. Models receive complete bounded page/cursor; content grants no authority. Contributions bind actual attempt/read basis and repeated IDs reject changed content. New requirements retain history, invalidate stale results/artifacts and fence late outputs. Separate execution threads share workflow context; canonical ThreadModelContext plus UsedAt/UsedByRequestID proves loaded context, briefs do not. Compact mutation receipts require explicit evidence reads. Results are candidates until canonical success/schema validation.

Fixed tools still run through configured model/canonical Flower, constrained to exact name/args and one retained invocation identity. Terminal retained tool result determines success even after model-response failure. Atomically retain full receipts in run files, bounded identity/path/original turn outcome in shared context. Size/response failure cannot make confirmed effects replayable. Output schema is tool receipt; custom schemas belong to Flower tasks. Changed args, second calls, missing results or uncertainty fail closed.

Each run has an identity-bound directory under output root, separate from project: inputs/ holds JSON/reference bytes/digest-time-source manifest, steps/<execution-node>/attempt-N/ isolates attempts, shared/ is explicit collaboration, outputs/ arbitrary files. Each Flower attempt thread also owns its independent default cwd under Flower state; the project, attempt directory, shared directory and outputs are explicit targets in workflow context. Designer threads use the same placement without ordinary conversation directory inheritance. Neither directory layout is an OS sandbox. Capture fixed files at publication and latest files when workspace becomes ready, revalidating scope. Text/locations are untrusted; URL/directory hashes describe retained locations, not fetched contents. Nested IDs/hashed filenames avoid collisions; missing/replaced roots block and browsing cannot escape. Format-0 history preserves original fixed-read/escaped-HTML/artifact semantics. [Work profiles](flower-work-profiles.md) owns shared agent.work authority.

## Persistence and lifecycle

Product process-locks apps/automation/workflows.sqlite and migrates atomically before readiness: 1→2 retains grants; 2→3 recovers revisions; 3→4 converts editable non-plugin drafts to generic tasks/blocks, removes joins, preserves template references and fences old grants. Old publications/results/plugin analysis stay unchanged; active work cancels by original identity. Converted drafts need review/republication; unsupported input remains unchanged. 4→5 repairs null/missing node arrays to `[]` while preserving revisions/times/request hashes/publications/grants/runs/threads; verify before renderer exposure. 6 adds workflow edit receipts atomically with definition writes; 5→6 preserves all definitions, publications, grants and execution records. Upstream schedules.sqlite/Floret remain opaque. Shutdown stops scheduler, drains controller, stops AI, closes stores. Acquire model generations via readiness lease.

# Boundaries

[Interaction](automation-interaction.md) owns canvas/references/run files/readiness/floating UI. Definitions exclude layout/viewport; drafts/offline intents confer no authority.

# Evidence

internal/automation, codeapp automation migration/API tests and AI automation/flower_work tests cover recursive control, exact receipts/authority, context/results, scope, empty-draft repair, original retries and unchanged unsupported stores. Installed-host agent_work qualification uses real Floret/scripted provider; renderer/AutomationFlower/readiness suites cover UI composition, localization, 500-item parallelism and reconnect. An isolated actual Desktop Runtime with copied schema-4 state reproduced the former empty-canvas boundary and verified repaired library/editor/Flower via HTTP/storage. These fixture boundaries do not imply paid-provider qualification.
