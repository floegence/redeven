---
type: AI Tool Contract
title: Flower child runtime and parent event boundary
tags: [ai, floret, subagent_manage, permissions]
lifecycle: contract
reviewed_at: "2026-11-26"
---
# Summary

Floret owns child execution, reports and parent events. Redeven projects them without acquiring lifecycle or replay authority. Await delivers matching reports to the parent model; user Stop follows ownership, not the await selection. Cancellation admission is not a settled outcome.

# Contract

## Child runtime
`subagent_manage` supports spawn(task_name,task_description,message), send_input(target,message), close(target), close_all, await(ids), wait(ids), list, status and inspect. Status/inspect deduplicate target then ids. The pure action decoder rejects foreign non-null fields (even empty filters) before resource checks; strict-provider null means omitted. Bounded model correction preserves valid values. Rejections are not actionable Activity. Scope, stale targets, storage and permissions remain execution checks.

`await` freezes child executions at the first scoped read (Floret v7.128.0). `until` defaults to `all`; `any` returns the ready batch. No timer or idle-parent wake. Attention, failure, replacement, deletion or steer may return early. Admission preserves the invocation context: steer yields without cancelling children; Stop and host cancellation bound admitted work. Read the final assistant handoff for the exact thread/turn/run. Activity renders selected targets with localized wait copy. Use bounded `wait` for timed decisions.

Stop covers the selected ownership subtree, not await IDs, even for an idle root. Floret v7.129.0 supplies the root, exact triples and content-bound key. Check RWX and product scope for every target at disclosure and mutation. Empty `stop_scope` offers no command. An uncertain click retains its original set, never a replacement. `admitted` means stopping; `suppressed` blocks automatic continuation, not proof of process exit; `already_ended` means independently ended. Partial receipts retain the confirmed prefix. Delegated Send/Steer carry the live direct parent's execution; later user input is independent.

Orderly shutdown lets an observer commit and fences new model streams, including refits/retries. Reopen does not rearm. Explicit Retry uses committed results; unknown effects cannot replay, even after a crash.

send_input steers active work or starts an idle turn, including after completion/cancellation. close cancels one child; close_all covers unfinished direct children across parent turns under current_thread (default). Reject current_run and list/target filters. Neither deletes history nor includes descendants.

`accepted`/`accepted_count` identify cancellation admission for exact triples; stopped/closed count settled children only, excluding previously terminal ones. `affected_ids` lists confirmed admissions. On batch failure retain confirmed siblings, `unconfirmed_ids` and `unattempted_ids`. Each child's state/failure is authoritative. Failed projection after commit means non-retryable uncertainty; Activity marks the target unknown. Inspect before acting. The model gets all candidates; Activity shows up to 200 with explicit truncation and total count.

Keep identity, name, status, turn, queue count, failure and interactions; omit display timestamps, redundant IDs/counts and UI flags. Spawn/wait omit repeated descriptions; list/inspect retain them. Only a complete handoff replaces a preview. Handoffs bypass generic caps; explicit event reads preserve full pages. Bounded-wait metadata uses original results. Tool descriptions do not prescribe coordination.

`attention_required` reports canonical input/approval counts. The child's request stays blocked at its own boundary; no second parent confirmation. Parent may use ready reports, work independently or ask. Unchanged attention is not progress or timeout. Parent UI follows its own lifecycle, child badges show real requests, and persisted parent requests survive restart.

### Child ownership and historical references
Forks copy conversation facts, not child ownership. Missing targets are missing, never completed/timed out.

## Parent events
Published subagent_read_events reads only events addressed to the current parent, including earlier turns. Floret atomically records canonical completion, failure, cancellation, interruption, normalized timeout and input/approval attention references. Browser state is temporary reading/disclosure only.

# Boundaries

Labels/previews are not identity/results. Redeven never queries Floret storage, persists child lifecycle/handoffs, infers membership from Activity or adds publication, permission-snapshot, recovery, receipt, budget or authority-barrier state. Events are context observations, not another result store or scheduler. Original message owns task/execution authorization.

# Evidence

internal/ai/subagents_cancellation_test.go covers cancellation, retained continuation, races, partial results and public reload. subagents_model_payload.go owns projection. subagents_arguments_test.go and subagents_arguments_integration_test.go cover pre-effect validation, provider feedback, valid execution, Activity, restart and next-turn history. tool_contract_clarity_test.go checks sent schemas across adapters.
