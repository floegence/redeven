---
type: AI Runtime Contract
title: Floret thread runtime integration
tags: [ai, floret, threads, runtime]
quality_exception: Typed Floret ThreadService lifecycle and restart contract covering canonical journal ownership, idempotent effects, and migration safety.
lifecycle: contract
reviewed_at: "2026-11-09"
---
# Summary

Floret v7 ThreadService alone owns active/canonical lifecycle. It prepares historical sources once on upgrade. Redeven authorizes endpoints, resources and provider/tool effects. Send/Respond/Cancel/Retry/CompactContext return typed state before continuation.

# Contract

## Typed runtime
Canonical records deduplicate; drafts and execution tokens stay transient. Use optional ThreadGoalController/WithAgentGoals for [Goals](flower-goals.md). See [adapter](floret-redeven-adapter-and-projection.md).

Floret verifies both released v12 retained-output projections on continuation. Only verified range-render changes reset native model state. Reject other prefix drift before dispatch without rewrite or replay.

v7.109.1 permits validated late host-work receipts between other turns' entries under original execution identity. Reject other foreign entries, missing members and invalid ancestry. Memory, SQLite and restart tests cover overlap without schema or history edits.

Automatic host-work returns use the dispatch execution receipt rather than mutable conversation defaults. Normal user sends still assert the persisted model. Project coordinators do not replay computer primitives; [report recovery](../architecture/project-worker-routing.md#return-and-recovery) reauthorizes the selected model without replaying the user input.

## Automatic display preparation
Observe public per-thread readiness. Reuse canonical anchors on restart. Index hidden Activity only at detail read. Avoid global startup sweeps and keep other threads available on failure.

## Identical consecutive tool calls
v7.98.0 counts each tool call including provider-hosted calls. Match tool and arguments including description, ignoring JSON formatting and object order. Preserve numeric precision, types, strings and array order. Different calls break streaks even within batches. Ignore IDs, fragments and transport retries. Honor exemptions for completed bounded waits and changed polling tokens.

At limit persist paired rejection before authorization. Allow one model decision to adjust or summarize, then stop on repetition. Admitted child events reset at next request. Preserve sibling results and completed reports through failure, restart and explicit Retry. No polling heuristics, replay or child restart.

# Boundaries

Use published Floret only, without internal imports, private reads, sibling wiring or lifecycle mirrors. Import retired queued inputs once and remove staging rows.

# Evidence

- `redeven:go.mod` - Source.
- `redeven:internal/session/floret_v7_dependency_contract_test.go` - Enforces exact published-v7 adoption and rejects retired imports.

Floret v7.107.5 schema 36 fences pending Activity membership to tools even with shared thinking IDs. Rebuild schema-35 manifests from canonical source. Immutable released-writer evidence covers cold bounded reads, full View, Send, Retry, Fork and restart. Surface residual authority corruption as per-thread unavailability without product repair.
