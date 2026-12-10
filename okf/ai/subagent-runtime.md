---
type: AI Tool Contract
title: Flower child runtime and parent event boundary
tags: [ai, floret, subagent_manage, permissions]
lifecycle: contract
reviewed_at: "2026-11-29"
---
# Summary

Floret owns child execution, reports and parent events. Redeven projects them without acquiring lifecycle or replay authority. Await delivers matching reports to the parent model; user Stop follows ownership, not the await selection. Cancellation admission is not a settled outcome.

# Contract

## Child runtime
Named operations check each target in its direct-parent scope using Floret's indexed summary lookup. Missing and foreign children are indistinguishable. Explicit waits observe only the requested group; unfiltered discovery and explicit whole-group operations may enumerate siblings.

`subagent_manage`: spawn(task_name,task_description,message), send_input(target,message), close(target), close_all, await(ids), wait(ids), list, status, inspect. Status/inspect deduplicate target then ids. Before resource checks, reject foreign non-null fields, even empty filters; strict-provider null means omitted. Bounded correction keeps valid values. Rejections are not actionable Activity. Execution checks scope, stale targets, storage and permissions.

For Floret-backed children, spawn and send_input pass the live parent Thread/Turn/Run to Floret. Floret records parent-authored messages as canonical `user` input with a source marker, then adds a model-visible parent-agent cue only to the provider projection. Canonical message text and Flower presentation remain unchanged; the cue grants no authority. Ordinary direct user input carries no parent marker. Do not add a second Redeven prefix or reconstruct attribution in the host.

`await` freezes executions on first scoped read (Floret v7.128.0). `until` defaults to `all`; `any` returns the ready batch. No timer or idle-parent wake. Attention, failure, replacement, deletion or steer may return early. Preserve invocation context: steer yields without cancelling children; Stop/host cancellation bound admitted work. Read the final assistant handoff for the exact thread/turn/run. Activity localizes selected targets. Use bounded `wait` for timed decisions.

Stop covers the selected ownership subtree, including children of an idle root. The reading header provides the direct child count and a stop-candidate hint. Opening the child menu pages direct members. Clicking Stop on the hint resolves the exact targets and displays them for confirmation. Recheck RWX and product scope at disclosure and mutation. An uncertain request retains the root, exact execution triples and Floret's content-bound key. `admitted` means stopping. `suppressed` blocks automatic continuation. `already_ended` means the execution ended independently. Partial receipts retain the confirmed prefix. Delegated Send and Steer carry the live direct parent's execution. Later user input is independent.

Orderly shutdown lets an observer commit and fences new model streams, including refits/retries. Reopen does not rearm. Explicit Retry uses committed results; unknown effects cannot replay, even after a crash.

send_input steers active work or starts an idle turn, including after completion/cancellation. close cancels one child; close_all covers unfinished direct children across parent turns under current_thread (default). Reject current_run and list/target filters. Neither deletes history nor includes descendants.

`accepted`/`accepted_count` identify cancellation admission for exact triples; stopped/closed count settled children only, excluding previously terminal ones. `affected_ids` lists confirmed admissions. On batch failure retain confirmed siblings, `unconfirmed_ids` and `unattempted_ids`. Each child's state/failure is authoritative. Failed projection after commit means non-retryable uncertainty; Activity marks the target unknown. Inspect before acting. The model gets all candidates; Activity shows up to 200 with explicit truncation and total count.

Keep identity, name, status, turn, queue count, failure and interactions, not timestamps, redundant IDs/counts or UI flags. Only list/inspect repeat descriptions. Only complete handoffs replace previews; generic caps exclude handoffs. Explicit event reads preserve pages. Bounded-wait metadata uses original results. Tools prescribe no coordination.

`attention_required` reports canonical input/approval counts. The child stays blocked; no second parent confirmation. Parent may use ready reports, work independently or ask. Unchanged attention is neither progress nor timeout. Parent UI follows its own lifecycle; child badges show real requests. Persisted parent requests survive restart.

### Historical references
Forks copy conversation facts, not child ownership. Missing targets are missing, never completed/timed out.

## Parent events
`subagent_read_events` reads only this parent's events across turns. Floret atomically records completion, failure, cancellation, interruption, normalized timeout and input/approval references. Browser state only controls reading/disclosure.

# Boundaries

Labels are not identity; previews are not results. No direct Floret storage reads, persisted child lifecycle/handoffs, Activity-derived membership or parallel publication, permission, recovery, receipt, budget or barrier state. Events inform context, not scheduling. The original message authorizes the task.

# Evidence

See internal/ai/subagents_cancellation_test.go (cancel, continuation, races, partial results, reload), subagents_model_payload.go (projection), subagents_arguments_test.go and subagents_arguments_integration_test.go (validation, feedback, execution, Activity, restart/history), and tool_contract_clarity_test.go (provider schemas).
