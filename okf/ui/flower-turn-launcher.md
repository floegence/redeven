---
type: UI Contract
title: Flower turn submission, outbox and input recall
tags: [ui, flower, composer, commands]
lifecycle: contract
reviewed_at: "2026-12-16"
---
# Summary

Freeze text/resources before asynchronous storage or admission. Published SteerAck/SendAck and canonical summaries identify execution without post-commit history reads. Observation supplies presentation. Drafts and uncertain recovery retain exact request identity.

# Contract

## Submission

Offer Resume only when composer is empty and Floret confirms Stop. Await model/effort edits and freeze thread/turn/run/settings revision. Start one new turn with current model/effort, original restrictions and no user message. Preserve source. Stale revisions need refresh and explicit click. Drafts/files/references prioritize Send. Enter/reconnect cannot resume. Handle uncertain effects via **Inspect and continue**.

Enter/Send → `SteerAck`: idle starts; active guides same execution at steering boundary. Cmd+Enter (macOS)/Ctrl+Enter → queued `SendAck`; Shift+Enter newline; IME never submits. Localize both modes. Both adapters preserve frozen `submission_mode`; legacy defaults queued. Structured answer, approval, slash and inline edit are distinct. Send now uses `SteerQueued` on exact queued item with its idle configuration. Release preparation only on confirmed consumption; `LookupSteer` reconciles across cancellation/restart. Floret v7.116.0 withdraws pending authorization, retaining dispatched tools, Stop, restrictions and deadlines. `tools.YieldSignal` releases terminal waits, not processes.

On structured submission freeze answer in transcript receipt. Allow ordinary drafting immediately but block Send until confirmation. Canonical questions/approvals take precedence. Restore answer on definite failure without losing draft. Uncertain outcomes stay pending without replay.

Reject missing, duplicate, invalid or conflicting IDs; legacy RPC alone fills omissions. Goals share outbox. Stage resources for authorized root before empty-thread admission. Unknown effects cannot replay. Localize `floret_context_prefix_drift`, preserve results and offer restoration/explicit Retry after canonical confirmation. Floret owns repair/history/work.

**View execution result** reads authorized failed turn. Show exit only for Floret completion matching unknown invocation and terminal process/tool/thread/turn/run. Separate process exit from tool outcome. Bounded output reads change neither. **Inspect and continue** starts an explicit new request.

### Immediate send feedback

Verify writable settings and identity before bounded idle Enter/queue admission. Time scope/locks, replay lookup, settings, input/rules, authority persistence, admission and receipt separately. Correlate provider HTTP write by run for local dispatch.

Paint pending row immediately. One ordered outbox accepts overlapping submissions. Consume only submitting draft. Live confirmation releases next command and supersedes late replies. Retain row/section identity, preview and image geometry through publication. Omit applied steering labels. Keep queue in dock.

`createFlowerSendMotion` fades bubble and attachments once over 160 ms per explicit send, Send now, private question, child guidance or structured answer. Share preview/publication deadline by request. Skip history, toolbars, later updates, forced colors and reduced motion.

Keep transcript insets consistent across chat, questions and approvals. Prompts handled in the composer occupy no timeline row. Reserve the localized answered label and keep the answer's dimensions and spacing stable from submission through publication.

`flowerScrollTail` reveals the submitted answer on first paint and paces the remaining distance as the composer shrinks or the next question opens. Preserve the reading position through native scroll clamping and release temporary space at the tail. Manual scroll interrupts.

`bindFlowerComposerMotion` anchors the footer and retargets from the current height. Allow 220 ms for mode changes and 160 ms for editing. Share the behavior with private chat. Skip motion for reduced motion, forced colors, active drag or resize, and the collapsed companion.

For Send now use same transcript/outbox bound to original thread/item, never launch a new message. Hide dock duplicate while pending; preserve refs/files. Dismissing failed local row reveals remaining canonical item. Rejection/uncertainty retains input and exact per-row Retry (explicit queue in dock). 5xx grants neither rejection nor new ID. Copy/restore/remove do not send. Localize unavailable workspace without paths. Prepare canonical authority once; full model history gates execution, not paint.

Send/Latest supersedes stale history/body/anchor demand with bounded tail interest in the existing viewport. Pre-admission reads cannot confirm. Running alone cannot resume follow. Show completion immediately; later reading/navigation wins. Read recovery never resends.

### Restored data and preserved inputs

Capture storage generation even while paused. Rejected input stays copyable/restorable. New Send never resumes old effect/approval.

### Context preview presentation

Focus insertion and raise draft above source. Mobile files use modal band; Ask/inspector above, command menu higher. `FlowerContextPreviewWindow` serves launcher/draft/canonical snapshots. Launcher owns I/O/order/URL, Flower validity. Markers preserve input; Escape closes preview first.

## Input recall

Unmodified Up in exactly empty textarea recalls newest canonical ordinary user text from selected thread. Exclude metadata, secrets, answers and resources. PromptCard shows caret alone, ordinary input localized placeholder. Scope, availability, candidate or draft changes end recall without overwriting drafts, mutation or send.

## Latest sent message editing

[Inline editing](flower-message-editing.md) owns original-row draft, resources, revision and retry. Bottom draft stays independent.

# Boundaries

Outbox owns unconfirmed non-secret browser input and identity, never canonical state. Confirmation or terminal cleanup retires transport state without another durable command.

# Evidence

The pagedInputResponse, pagedSend and composerStability browser tests sample answer visibility, spacing, focus and movement across frames in short and long conversations.

FlowerContextPreviewWindow, flowerInputHistory, sendLatest browser regressions and built check-flower-send-latest.mjs cover both adapters, wire, immediate paint, ordering, reading, recovery, English/Chinese and reduced motion.
