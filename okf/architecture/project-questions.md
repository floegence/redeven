---
type: Product Architecture
title: Project questions and answer delivery
tags: [projects, flower, storage, permissions]
lifecycle: contract
reviewed_at: "2026-12-22"
---
# Summary

Use the [work item](project-workspaces.md) as the durable identity across Worker attempts. A role can request business input without occupying a runtime wait. A question can exist before work is assigned. Its reply is data for the original role. It conveys no permission to run commands, change targets or apply results.

# Contract

## Publishing

Expose `project_ask` only within the active interactive role scope, with a live principal, write and execute access and a writable model permission. Exclude private agents, reviewed deliveries, unattended runs and report-only recovery. The coordinator checks existing facts first. It may ask one bounded group of non-secret questions with distinct IDs and explicit selection or text modes. It can end the turn immediately. Keep independent goals available. Include a bounded index of unresolved questions in the originating coordinator's context.

A private Redi Worker may use `worker_needs_input` to report missing facts, evidence references and observed effects. Record a confirmed blocker in the attempt output, settle as interrupted and notify its coordinator. Unknown effects keep the attempt unknown. A report cannot issue a question. The coordinator checks evidence before requesting input. Text from an external CLI cannot become an actionable permission request.

## Identity and decisions

Projects schema 30 adds `project_questions` to version 29. Persist the owner-scoped project, source thread, role revision, turn, run, tool and effect identities, stable publication request and immutable question group. If present, require a linked item and its exact latest attempt. Outstanding linked questions block reservation and acceptance for that item. Do not manufacture a work item or assign a request to the most recent Worker in a multi-task chat.

Require the same live interactive principal and permissions for reads and answers. Drop question bodies on access loss. The project-scoped `questions` endpoint reads question state and routing hints across authorized summary pages, including unselected threads and active delivery proposals. A missing attention snapshot signals unavailable data. Do not open private Worker histories for this projection. Refresh on task settlement, opening the list, replies and periodic reconciliation. Pause Worker and question snapshots while hidden. Refresh both on return. Keep native authority with Floret and the delivery service.

Label a native reply with the first non-secret question header or prompt when the first question is public. Otherwise use the role. Preserve explicit item bindings. Only a single dispatch in the same project, thread, turn and run identifies a specific attempt. Open ambiguous or unassigned requests as standalone details within the same pane. Keep delivery previews separate from native approvals. Inspect the live request on its own thread and run. Move the active form into the pane while inspecting it, keep the chat editor independent and restore the form on return. Do not duplicate submission or reuse an old selection for a later run.

Answer or dismiss by question ID. Validate current identity, permissions, role and item revision, and each ordered response. Reject partial, mixed and unknown choices. Commit one answer set with a server-owned delivery key and storage generation. Exact retries retain the same receipt. Conflicts cannot replace it. Archiving invalidates outstanding decisions even after restoration. Dismissal does not stop a run.

## Delivery and recovery

Deliver only through the originating thread's authenticated `SendUserTurn` path. Present the selected labels and written answers as user text. Add trusted `project_answer` context with canonical IDs. Validate this context on idempotent replay. A failed or interrupted acknowledgment remains saved. Explicit recovery uses the original key and Floret lookup before admission. Never create a replacement request, change the target or infer execution from acceptance.

# Boundaries

Ordinary chat uses non-steering admission even if a native request races the send. An idle chat starts immediately. A busy chat may queue. Only the native response or approval command can resolve the matching runtime interaction. Explicit live terminal sharing keeps its separate idle check. See [workspace interaction](project-interaction.md) for placement and [turn admission](../ui/flower-turn-launcher.md) for outbox behavior.

# Evidence

`TestProjectAttentionTargets` checks routing and private prompt exclusion. `TestProjectQuestionAccessHTTP` checks owner login and permissions. `TestProjectQuestions` covers migration, answer conflicts and restart. `TestProjectQuestionDeliveryRecovery` covers revoked access and lost receipts. `TestProjectWorkerNeedsInput` exercises a private report through the provider. `TestProjectWorkItemConcurrentContinuation` covers blocked and concurrent successors. Project browser tests and `checkProjectWorkspace.mjs` exercise shared drafts, native queuing, independent tasks, mirrored answers and the Worker list.
