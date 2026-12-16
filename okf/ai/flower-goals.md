---
type: AI Interaction Contract
title: Flower thread Goals
tags: [ai, flower, goals, recovery]
lifecycle: contract
reviewed_at: "2026-11-17"
---
# Summary

Floret owns canonical Goal, model tool, reflection and completion; Redeven authorizes and presents facts. Stop/navigation/recovery remain usable; unresolved requests never imply successful mutation. Stop cancels execution and reflection; deletion only cancels future Goal checks.

# Contract

## Compaction and continuation
[Manual compaction](model-context-usage-and-compaction.md#manual-compaction) defaults to explicit `continue_goal`. Retry/restart use canonical preparation and confirmed tools.

## Goal ownership and execution
Floret journals user and model changes by request ID and expected version. Unfinished Goals survive continuation and context restoration.

Show an applied model setting once in continuous Activity with agent attribution and objective detail. Match Floret's unique tool item across pages/deferred text by thread, turn, run and source call. Use mutation rows for paired deletions and separate rows for user edits. Preserve unbound changes, conflicts, review evidence and failed/uncertain calls.

## Interaction and recovery
Typed or selected `/goal` inserts a chip sharing editor type and line box. Preserve composer, footer and transcript geometry through single-line edits and exit. Autosize multiline input normally. Sync native conversion immediately so empty drafts show the localized placeholder.

Use current confirmed reading interest for the popup. Confirm through the same coordinator before editing, explicitly on unbounded adapters. Auxiliary reads cannot change membership. Preserve drafts on conflict or binding failure. Review current Goal on version conflict. Retry with exact thread validation and existing uploads.

# Boundaries

## Todo
Default tools, capability lists and prompts omit `todo_write` and Todo state. Goal works independently.

# Evidence

- redeven:internal/ai/activity_goal_test.go
- redeven:internal/ai/thread_goal.go
