---
type: UI Contract
title: Redi turn submission, outbox and input recall
tags: [ui, flower, composer, commands]
lifecycle: contract
reviewed_at: "2026-12-22"
---
# Summary

Freeze text/resources before asynchronous storage or admission. Published SteerAck/SendAck and canonical summaries identify execution without post-commit history reads. Observation supplies presentation. Drafts and uncertain recovery retain exact request identity.

# Contract

## Submission

Offer explicit Resume only for empty composer and confirmed Stop. Await model/effort edits. Freeze thread/turn/run/settings revision. Preserve source. Start one turn with current model/effort, original restrictions and no message. Stale revisions require refresh and click. Prioritize Send for drafts/files/references. Never resume on Enter/reconnect. Resolve uncertainty via **Inspect and continue**.

For [Projects](../architecture/project-questions.md), ordinary chat always uses `SendAck`. Hide immediate steering for queued messages. Explicit terminal sharing retains idle-only admission.

In other hosts, Enter/Send (`SteerAck`) starts idle work or guides active execution at steering boundary. Cmd+Enter (macOS)/Ctrl+Enter queues (`SendAck`). Shift+Enter inserts newline. IME never submits. Localize modes. Both adapters preserve frozen `submission_mode` (legacy queued). Keep structured answer, approval, slash and inline edit separate. Send now uses `SteerQueued` on exact item with idle configuration. Release preparation on confirmed consumption only. `LookupSteer` reconciles cancellation/restart. Floret v7.116.0 withdraws pending authorization preserving dispatched tools, Stop, restrictions and deadlines. `tools.YieldSignal` releases terminal waits only.

Freeze structured answer in transcript receipt. Allow drafting. Outside Projects block Send until confirmed. Prioritize canonical questions/approvals. On definite failure restore answer beside retained draft. Hold uncertainty without replay.

Reject missing, duplicate, invalid or conflicting IDs (only legacy RPC fills omissions). Goals share outbox. Stage authorized root resources before empty-thread admission. Never replay unknown effects. Localize `floret_context_prefix_drift`, preserve results and offer restore/explicit Retry after canonical confirmation. Floret owns repair/history/work.

**View execution result** reads authorized failed turn. Require Floret completion matching unknown invocation and terminal process/tool/thread/turn/run before showing exit separately from tool outcome. Bounded reads change neither. **Inspect and continue** starts new explicit request.

### Immediate send feedback

Verify writable settings and identity before bounded idle Enter/queue admission. Time scope/locks, replay lookup, settings, input/rules, authority persistence, admission and receipt separately. Correlate local provider HTTP write by run.

Paint pending immediately. Serialize overlapping submissions in one outbox. Consume only submitting draft. Live confirmation releases next command and supersedes late replies. Preserve row/section identity, preview and image geometry through publication. Omit applied steering labels. Keep queue docked.

`createFlowerSendMotion` fades bubble/attachments once over 160 ms per explicit send, Send now, private question, child guidance or structured answer. Share preview/publication deadline by request. Exclude history, toolbars, updates, forced colors and reduced motion.

Align chat, question and approval insets. Omit composer prompts from timeline. Reserve localized answered label and stable answer geometry through publication.

`flowerScrollTail` reveals answer on first paint, pacing remaining distance through composer shrink or next question. Preserve position across native clamping. Release temporary space at tail. Manual scroll interrupts.

`bindFlowerComposerMotion` anchors the footer for live changes within one visible conversation (220 ms mode, 160 ms edits), including private chat. Skip for reduced motion, forced colors, drag/resize and collapsed companion.

On navigation, cancel the outgoing motion and measure the destination editor afresh. Restore a question, approval or draft without replaying its arrival. Keep unknown or stale decisions inert until confirmed. Position the transcript against actual choices, not the lazy placeholder, including on cached returns. Restore a saved reading position before defaulting to the tail. Superseded reads cannot move the current conversation.

Send now uses the same transcript and outbox for the original thread/item without creating a message. Hide dock duplicate while pending and preserve references/files. Dismissing failed row reveals surviving canonical item. Rejection/uncertainty retains input and exact Retry (explicit queue in dock). 5xx proves no rejection and grants no new ID. Copy/restore/remove never send. Localize unavailable workspace without paths. Prepare authority once. Full model history gates execution alone.

Send/Latest replaces stale history/body/anchor demand with bounded tail interest in current viewport. Ignore pre-admission reads for confirmation. Running alone cannot resume follow. Show completion immediately. Later reading/navigation wins. Recovery never resends.

### Restored data and preserved inputs

Capture storage generation even while paused. Rejected input stays copyable/restorable. New Send never resumes old effect/approval.

### Context preview presentation

Focus insertion above source. On mobile layer files in modal band, Ask/inspector above and command menu highest. `FlowerContextPreviewWindow` serves launcher/draft/canonical snapshots. Launcher owns I/O/order/URL, Redi validity. Markers preserve input. Escape closes preview first.

## Input recall

Plain Up in exactly empty textarea recalls selected thread’s latest canonical ordinary user text. Exclude metadata, secrets, answers and resources. PromptCard shows caret alone, ordinary input localized placeholder. Scope, availability, candidate or draft changes end recall without mutation or send.

## Latest sent message editing

[Inline editing](flower-message-editing.md) owns original-row draft, resources, revision and retry. Bottom draft stays independent.

# Boundaries

Outbox owns unconfirmed non-secret browser input/identity. Confirmation or terminal cleanup retires transport state without durable commands.

# Evidence

pagedInputResponse, pagedSend and composerStability sample per-frame answer visibility, spacing, focus and motion in short/long chats.

threadPresentation covers cold, cached, stale and superseded destinations. `TestServerFlowerWaitingThreadInBrowser` checks live motion, static return and retained input over HTTP/SSE.

FlowerContextPreviewWindow, flowerInputHistory, sendLatest and built check-flower-send-latest.mjs cover adapters, wire, first paint, order, reading, recovery, English/Chinese and reduced motion.
