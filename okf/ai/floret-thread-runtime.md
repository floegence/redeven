---
type: AI Runtime Contract
title: Floret thread runtime integration
tags: [ai, floret, threads, runtime]
quality_exception: Typed Floret ThreadService lifecycle and restart contract covering canonical journal ownership, idempotent effects, and migration safety.
lifecycle: contract
reviewed_at: "2026-12-21"
---
# Summary

Floret v7 ThreadService alone owns active/canonical lifecycle. It prepares historical sources once on upgrade. Redeven authorizes endpoints, resources and provider/tool effects. Canonical records deduplicate; drafts and execution tokens stay transient. Send/Respond/Cancel/Retry/CompactContext return typed state before continuation.

# Contract

## Resume and Retry
Bind the frozen Resume receipt on acknowledgment even if Agent creation fails. For unbound failed Resumes, use the scoped Floret `ThreadTurnRequestReader` with exact thread, turn and run. Verify request, endpoint, user, namespace and configuration. Expose `can_retry` in history and live updates. Missing proof or uncertain effects disable Retry.

Only explicit Retry can bind a verified orphan after rechecking caller and execution. Preserve configuration and renew effect and terminal consent.

## Typed runtime
For an admitted turn, use ThreadTurnResultReader with authorized scope, thread, turn and opening RunID. Floret validates admission and projects the canonical outcome and bounded final preview. A resumed run may differ. Never substitute a thread preview or a history page.

Use optional ThreadGoalController/WithAgentGoals for [Goals](flower-goals.md). See [adapter](floret-redeven-adapter-and-projection.md).

Verify both v12 retained-output projections on continuation. Only verified range-render changes reset native state. Reject other prefix drift predispatch without rewrite or replay.

v7.109.1 accepts interleaved late host-work receipts under verified original execution identity. Reject other foreign entries, missing members and invalid ancestry.

Automatic returns use dispatch receipts. User sends assert the persisted thread model or the configured Project role model. Role input freezes that selection with reasoning before admission. Coordinators never replay computer primitives. [Report recovery](../architecture/project-worker-routing.md#return-and-recovery) reauthorizes selected model without resending input.

## Automatic display preparation
Track public readiness per thread. Reuse anchors on restart. Index hidden Activity at detail read only. Isolate failures and avoid global sweeps.

## Identical consecutive tool calls
v7.98.0 counts all calls, including provider-hosted. Match tool and arguments including description, numeric precision, types, strings and array order. Ignore JSON formatting, object order, IDs, fragments and transport retries. Different calls break streaks within batches. Exempt completed bounded waits and changed polling tokens.

At limit persist paired rejection before authorization. Allow one model adjustment or summary. Stop on repetition. Admitted child events reset at next request. Preserve sibling results and reports across failure, restart and explicit Retry. No polling heuristics, replay or child restart.

# Boundaries

Use published Floret only. Exclude internals, private reads, sibling wiring and lifecycle mirrors. Import retired queued inputs once and remove staging rows.

# Evidence

- [Resume after restart](../../internal/ai/flower_resume_retry_test.go)
- `redeven:go.mod` - Source.
- `redeven:internal/session/floret_v7_dependency_contract_test.go` - Published v7 only.
- v7.107.5 schema 36 restricts pending Activity to tools even with shared thinking IDs. Rebuild schema-35 manifests from canonical source. Disable corrupt threads without product repair. Git `072007763` lists released-writer and overlap tests.
