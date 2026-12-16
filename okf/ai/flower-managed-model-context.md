---
type: AI Context Contract
title: Flower managed runtime facts
tags: [ai, flower, context, recovery]
lifecycle: contract
reviewed_at: "2026-10-22"
---
# Summary

Floret v7.47.1 owns chronological admission, semantic updates, context messages, compaction and recovery. Skill rediscovery uses one authoritative catalog and deterministic text; disabled or newly restricted skills cannot reuse an activation cache. [Goal changes](flower-goals.md) use Floret-owned typed context facts, separate from the four product-collected partitions.

# Contract

## Skill catalog and explicit reads
List available names and descriptions by priority/name. Prior instructions remain historical. Reject stale bodies for disabled, removed, restricted, unreadable or invalid skills. Measure request and body-result bytes separately from tokens.

## Snapshot lifecycle
Use `UserInput.Context` for submitted facts/refs and `ModelContextSnapshot` for automatic facts. Authorized reads and workspace subscriptions expose the same snapshot, location, changed/removed keys and latest request use. Share bounded detail cache and component with subtasks.

## Presentation
Show native input tokens, visible Unicode characters and recent cache rate independently for one confirmed request. Leave missing history unavailable. Never estimate tokens from characters.

# Boundaries

Flower collects and displays authorized facts without parsing history, persisting snapshots or migrating storage. Recheck permissions at dispatch.

# Evidence

- [Collector](../../internal/ai/prompt_workspace_context.go)

- [Canonical read projection](../../internal/ai/floret_thread_context.go)
