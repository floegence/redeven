---
type: AI Context Contract
title: Redi managed runtime facts
tags: [ai, flower, context, recovery]
lifecycle: contract
reviewed_at: "2026-10-22"
---
# Summary

Floret v7.47.1 owns chronology, semantic updates, context messages, compaction and recovery. Typed [Goal changes](flower-goals.md) stay separate from the four product partitions. Rediscover skills deterministically from one authoritative catalog with no stale activation cache.

# Contract

## Skill catalog and explicit reads
List names/descriptions by priority then name. Old instructions stay historical. Reject stale bodies for disabled, removed, restricted, unreadable or invalid skills. Count request and body bytes separately from tokens.

## Snapshot lifecycle
Put submitted facts/refs in `UserInput.Context`, automatic facts in `ModelContextSnapshot`. Authorized reads and subscriptions share snapshot, location, changed/removed keys and last request use. Share bounded detail cache and UI with subtasks.

## Presentation
Show native tokens, visible Unicode characters and recent cache rate separately per confirmed request. Never infer missing history or estimate tokens from characters.

# Boundaries

Redi displays authorized facts without parsing history, storing snapshots or migrating storage. Reauthorize at dispatch.

# Evidence

- [Collector](../../internal/ai/prompt_workspace_context.go)

- [Canonical read projection](../../internal/ai/floret_thread_context.go)
