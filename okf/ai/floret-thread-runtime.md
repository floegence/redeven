---
type: AI Runtime Contract
title: Floret thread runtime integration
tags: [ai, floret, threads, runtime]
quality_exception: Typed Floret ThreadService lifecycle and restart contract covering canonical journal ownership, idempotent effects, and migration safety.
lifecycle: contract
reviewed_at: "2026-11-09"
---
# Summary

Floret v7 ThreadService alone owns active/canonical lifecycle and one-time historical source preparation on upgrade. Redeven authorizes endpoints, resources and provider/tool effects. Send/Respond/Cancel/Retry/CompactContext return typed state before continuation.

# Contract

## Typed runtime
Canonical records deduplicate; drafts and execution tokens stay transient. Optional ThreadGoalController and WithAgentGoals expose [Goals](flower-goals.md). See [product adapter](floret-redeven-adapter-and-projection.md) for authorization, DTOs and live projection.

On historical continuation Floret verifies both released v12 retained-output projections. Only verified read-range rendering changes reset native model state; unrelated prefix drift fails before dispatch. Redeven never rewrites results or replays effects to repair a prefix.

v7.109.1 admits validated late host-work settlement between another turn's entries with original execution identity. Other foreign entries, missing same-turn members or invalid ancestry fail closed. Memory, SQLite and restart regressions cover overlap; no schema change, product journal repair or revision of historical failures.

## Automatic display preparation
Publish service readiness without a global sweep; observe public per-thread readiness, never scan/migrate upstream records. Restarts reuse canonical readiness anchors. Prepare hidden Activity field indexes only on explicit detail reads. New/ready threads remain available during other preparation; report failures without rewriting history.

## Identical consecutive tool calls
Since v7.98.0 Floret counts individual calls, including provider-hosted ones. Only equal tool and arguments (including description) match. Normalize JSON formatting/object order, preserving numeric precision, strings, array order and types. A different call/hosted invocation resets the sequence; alternating batches are not identical. Call IDs, streaming fragments and transport retries add no calls. Keep upstream exemptions for completed bounded waits and changed polling tokens.

At the limit reject before authorization/execution and persist the paired non-execution result. Give the model one decision to adjust or summarize; unchanged continuation stops the turn. Admitted child events reset the sequence at the next request boundary. Confirmed sibling results and completed reports survive failure, restart and explicit Retry. No product polling heuristic, automatic replay or child restart.

# Boundaries

Redeven never imports Floret internals, reads Floret storage, copies canonical lifecycle into product SQL, or uses sibling source wiring in formal validation. Product migrations may import retired queued inputs once into the typed runtime and then delete their staging rows.

# Evidence

- `redeven:go.mod` - Source.
- `redeven:internal/session/floret_v7_dependency_contract_test.go` - Enforces exact published-v7 adoption and rejects retired imports.

Published Floret v7.107.5 owns the schema-36 activity-membership preparation fence. Pending membership applies only to tool records, even when thinking and tools share a source identifier. Released schema-35 manifests rebuild from canonical source without rewriting conversation records. Cold bounded reads, full View, Send, Retry, Fork and restart are qualified using an immutable synthetic released-writer fixture. Redeven never repairs upstream domain records; residual authority corruption is an explicit per-thread unavailable summary, not a fabricated healthy view or global transport failure.
