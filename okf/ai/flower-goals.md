---
type: AI Interaction Contract
title: Redi thread Goals
tags: [ai, flower, goals, recovery]
lifecycle: contract
reviewed_at: "2026-11-17"
---
# Summary

Floret owns Goals, tools, reflection and completion. Redeven authorizes and presents them. Keep Stop, navigation and recovery available. Unresolved requests never imply successful mutation. Stop cancels execution and reflection. Deletion cancels only future checks.

# Contract

## Compaction and continuation
[Manual compaction](model-context-usage-and-compaction.md#manual-compaction) defaults to explicit `continue_goal`. Retry/restart use canonical preparation and confirmed tools.

## Goal ownership and execution
Floret journals changes by request ID and expected version. Unfinished Goals survive continuation and restore.

Show each agent set as an [ordinary tool call](../ui/flower-tool-sequences.md) with its objective. Report whether it took effect from the confirmed result. Match changes across pages and deferred text by thread, turn, run and source call. Pair deletions with mutations. Separate user edits. Keep unbound changes, conflicts, review evidence and failed or uncertain calls.

## Interaction and recovery
Typed or selected `/goal` inserts a chip matching editor type and line box. Keep composer, footer and transcript stable on single-line edits/exit. Autosize multiline input. Sync conversion immediately for localized empty placeholder.

Use confirmed reading interest for the popup. Reconfirm before edits via the same coordinator, explicitly on unbounded adapters. Auxiliary reads cannot change membership. Preserve drafts on conflict or binding failure. Review version conflicts. Validate thread and reuse uploads on retry.

# Boundaries

## Todo
Default tools, capabilities and prompts exclude `todo_write` and Todo state. Goals are independent.

# Evidence

- redeven:internal/ai/activity_goal_test.go
- redeven:internal/ai/thread_goal.go
