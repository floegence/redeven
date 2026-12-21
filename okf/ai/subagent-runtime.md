---
type: AI Tool Contract
title: Redi child runtime and parent event boundary
tags: [ai, floret, subagent_manage, permissions]
lifecycle: contract
reviewed_at: "2026-11-29"
---
# Summary

Floret owns child execution, reports and parent events. Redeven projects them without lifecycle or replay authority. Await sends matching reports to the parent model. User Stop follows ownership regardless of selection. Admission alone never proves settlement.

# Contract

## Child runtime
Use direct-parent Floret indexes. Hide foreign children as missing. Explicit waits inspect selected targets only. Unfiltered discovery and group operations may enumerate siblings.

`subagent_manage` accepts spawn(task_name,task_description,message), send_input(target,message), close(target), close_all, await(ids), wait(ids), list, status and inspect. Status/inspect deduplicate target then ids. Before resource checks reject foreign non-null fields including empty filters. Omit strict-provider null. Bounded correction preserves valid fields. Rejections lack actionable Activity. Recheck scope, freshness, storage and permissions at execution.

Pass live direct-parent Thread/Turn/Run on spawn, delegated Send and Steer. Floret marks parent-authored `user` input and adds a provider-only cue. Preserve text and presentation. Never infer attribution, repeat prefixes or grant authority. Independent user input stays unmarked.

`await` freezes executions at first scoped read (Floret v7.128.0). `until` defaults to `all`. `any` returns the ready batch. Attention, failure, replacement, deletion or steer can return early. Steer preserves children. Invocation Stop/host cancellation bounds work. No timer or idle-parent wake. Use `wait` for timing. Read final assistant handoff by exact thread/turn/run. Localize Activity targets.

Stop includes the subtree even under idle roots. Header shows direct count and Stop hint. Page direct children on open. Confirm exact targets. Recheck RWX and product scope on disclosure/mutation. Retain root, execution triples, Floret content-bound key and confirmed receipt prefix on uncertainty. `admitted` means stopping, `suppressed` bars auto-continuation, `already_ended` means independent completion.

Shutdown allows observer commit but fences streams including refits/retries. Reopen never rearms. Explicit Retry uses committed results without uncertain replay after crashes.

`send_input` steers active work or starts idle turns even after cancellation/completion. `close` cancels one child. `close_all` cancels unfinished direct children across turns in default `current_thread`. Reject `current_run` and list/target filters. Both preserve descendants and history.

`accepted`/`accepted_count` and `affected_ids` confirm triple admissions. Stopped/closed count new settlements only. Keep confirmed siblings, `unconfirmed_ids` and `unattempted_ids` on partial failure. Trust child state. Activity marks post-commit projection failures unknown. Inspect without retry. Show all candidates to model, ≤200 in Activity with truncation and total.

Keep identity, name, state, turn, queue count, failure and interactions. Omit timestamps, duplicate IDs/counts and UI flags. Repeat descriptions in list/inspect only. Replace previews with complete uncapped handoffs only. Preserve event pages and wait metadata.

`attention_required` shows canonical input/approval counts. No parent reconfirmation. Parent may use reports, continue or ask. Unchanged attention implies neither progress nor timeout. Keep parent UI independent, badges factual and saved parent requests across restart.

### Historical references
Fork copies facts without ownership. Missing targets imply neither completion nor timeout.

## Parent events
`subagent_read_events` spans this parent’s turns only. Floret atomically records completion, failure, cancellation, interruption, normalized timeout and input/approval refs. Browser controls disclosure only.

# Boundaries

Original message authorizes work. Labels confer no identity, previews no result, events no scheduling. No direct Floret storage reads, host-persisted lifecycle/handoffs, Activity membership or parallel publication, permission, recovery, receipt, budget or barrier state.

# Evidence

See `internal/ai` files `subagents_cancellation_test.go`, `subagents_model_payload.go`, `subagents_arguments_test.go`, `subagents_arguments_integration_test.go` and `tool_contract_clarity_test.go`.
