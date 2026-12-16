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
Use Floret indexed summaries in direct-parent scope. Foreign and missing children look alike. Explicit waits inspect selected targets only. Unfiltered discovery and whole-group operations may enumerate siblings.

`subagent_manage` accepts spawn(task_name,task_description,message), send_input(target,message), close(target), close_all, await(ids), wait(ids), list, status and inspect. Status/inspect deduplicate target then ids. Before resource checks reject foreign non-null fields including empty filters. Strict-provider null means omitted. Bounded correction preserves valid fields. Rejections offer no actionable Activity. Check scope, freshness, storage and permissions on execution.

Pass live direct-parent Thread/Turn/Run on spawn, delegated Send and Steer. Floret marks canonical parent-authored `user` input and adds a parent-agent cue only in provider projection. Preserve text and presentation. Cues grant nothing. Never infer attribution or prefix again. Independent user input is unmarked.

`await` freezes executions at first scoped read (Floret v7.128.0). Default `until` is `all`. `any` returns the ready batch. Attention, failure, replacement, deletion or steer may return early. Steer preserves children. Invocation Stop/host cancellation bounds admitted work. No timer or idle-parent wake. Use bounded `wait` for timing. Read final assistant handoff for exact thread/turn/run. Localize targets in Activity.

Stop covers the ownership subtree even under idle roots. Header shows direct count and Stop hint. Page direct children on menu open. Resolve and confirm exact targets on Stop. Recheck RWX and product scope at disclosure and mutation. On uncertainty retain root, execution triples and Floret content-bound key. Keep confirmed receipt prefix. `admitted` means stopping, `suppressed` bars auto-continuation, `already_ended` indicates independent completion.

Shutdown permits observer commit and fences new streams including refits/retries. Reopen never rearms. Explicit Retry uses committed results without uncertain replay even after crashes.

send_input steers active work or starts idle turns even after cancellation/completion. close cancels one child. close_all cancels unfinished direct children across turns in default current_thread. Reject current_run and list/target filters. Both exclude descendants and preserve history.

`accepted`/`accepted_count` track admissions for exact triples. Stopped/closed count newly settled children only. `affected_ids` confirms admissions. Preserve confirmed siblings, `unconfirmed_ids` and `unattempted_ids` on partial failure. Trust child state/failure. Projection failure after commit marks target unknown in Activity. Inspect before acting, never retry uncertainty. Model sees all candidates. Activity caps at 200 with truncation and total.

Keep identity, name, state, turn, queue count, failure and interactions. Omit timestamps, redundant IDs/counts and UI flags. Repeat descriptions only in list/inspect. Replace previews only with complete handoffs outside generic caps. Preserve explicit event pages and original bounded-wait metadata. Leave coordination to model.

`attention_required` exposes canonical input/approval counts. Child waits without duplicate parent confirmation. Parent may use ready reports, continue independently or ask. Unchanged attention signals neither progress nor timeout. Parent UI follows its lifecycle. Child badges show real requests. Persisted parent requests survive restart.

### Historical references
Fork copies facts without ownership. Missing targets imply neither completion nor timeout.

## Parent events
`subagent_read_events` spans this parent's turns only. Floret records completion, failure, cancellation, interruption, normalized timeout and input/approval refs atomically. Browser controls disclosure only.

# Boundaries

Original message authorizes work. Labels confer no identity, previews no result, events no scheduling. Avoid direct Floret storage reads, host-persisted lifecycle/handoffs, Activity-derived membership and parallel publication, permission, recovery, receipt, budget or barrier state.

# Evidence

See internal/ai/subagents_cancellation_test.go (cancel, continuation, races, partial results, reload), subagents_model_payload.go (projection), subagents_arguments_test.go and subagents_arguments_integration_test.go (validation, feedback, execution, Activity, restart/history), and tool_contract_clarity_test.go (provider schemas).
