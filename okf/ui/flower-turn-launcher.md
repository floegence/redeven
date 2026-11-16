---
type: UI Contract
title: Flower turn submission, outbox and input recall
tags: [ui, flower, composer, commands]
lifecycle: contract
reviewed_at: "2026-11-16"
---
# Summary

The immutable transport outbox captures text/resources before asynchronous storage/admission. Published SteerAck/SendAck and canonical summaries own execution identity; HTTP/RPC need no post-commit history read. Observation independently supplies presentation, while drafts and uncertain command recovery retain exact request identity.

# Contract

## Submission

Enter/Send uses SteerAck: idle starts,active applies guidance at steering boundary retaining task/execution. Cmd+Enter(macOS)/Ctrl+Enter queues SendAck; Shift+Enter newline,IME never submits. Localized placeholder explains both. Structured answers/approvals/slash/inline edits retain separate contracts. Frozen submission_mode crosses both host adapters/authority; omitted means queued for old/noncomposer callers,retry cannot change it. LookupSteer recovers canonical input after application/cancel/restart; live items confirm same outbox before/after receipt. Steering appears transcript,queued busy work in dock,no host lifecycle mirror.

Core rejects missing/duplicate/invalid/conflicting IDs; only legacy RPC may fill missing. Goals share outbox. Empty-thread Send binds staged resources to authorized root. Unknown effect outcome is terminal with explanation/no replay. Context drift maps floret_context_prefix_drift with localized restoration/explicit Retry after canonical confirmation,saved results retained; Floret owns history/host-work,no product repair/replay.

### Immediate send feedback

Capture text/ref/attachments before IndexedDB/HTTP,immediately render pending row and consume only captured draft. New edits persist. Request-key row/section survives receipt/live/history ordering; reserve image geometry/use staged authorized preview. Failed/unknown freezes command;5xx is not rejection/new-key authority. Send/Latest shares bounded-tail transition superseding history/anchor/item interests; reuse current interest and existing viewport owner. Running status alone cannot reclaim reading; immediate completion reveals output. Pre-admission read cannot satisfy confirmation. Live-first wins late receipt/error; later navigation/native reading/selection supersedes delayed preparation/follow. New drafts/overlapping identities persist,read recovery never resubmits.

Composer failures stay under original row with durable recovery,no duplicate dock; queue failures stay dock. Localize unavailable workspace without private paths. Retry same identity,copy/restore/remove never submit. Agent preparation binds persisted authority,no second write/lifecycle; full model history is execution prerequisite,not paint prerequisite.

### Restored data and preserved inputs

Capture storage generation immediately even paused. Rejected input remains copyable/restorable; execution requires explicit new Send,never old approval/effect resume.

### Context preview presentation

New contextual invocation focuses existing editor/insertion and raises retained draft above source. Mobile files use product-modal,Ask/inspector successive higher bands below command menu; no permanent desktop layer escalation. One FlowerContextPreviewWindow uses shared preview/text for launcher/draft/canonical snapshots. Launcher owns IO/order/URL,Flower validity. Related markers preserve input; Escape closes preview before companion.

## Input recall

Only selected-thread canonical ordinary user text,never metadata/secrets/structured answers. Unmodified Up in exactly empty textarea recalls newest; whitespace is nonempty. Thread change resets browsing,retains drafts. Context PromptCard has caret/no placeholder; ordinary composer retains localized placeholder. Recall restores no resources/mutation/submission; scope/availability/candidate/external-draft change ends browsing without overwriting text.

## Latest sent message editing

[Inline editing](flower-message-editing.md) owns separate original-row draft/resources/revision. Bottom draft stays intact; opening/canceling never stops or jumps. Unknown submission keeps exact Retry key.

# Boundaries

Outbox owns unconfirmed browser input/identity/presentation settings,never canonical queue/interaction/effect/turn/thread/Agent authority. Secret answers bypass it; confirmation/terminal cleanup removes transport state rather than creating another durable command.

# Evidence

FlowerContextPreviewWindow,flowerInputHistory tests,sendLatest browser regressions and built check-flower-send-latest.mjs cover both adapters/wire,immediate paint,ordering/reading,recovery and English/Chinese/reduced motion.
