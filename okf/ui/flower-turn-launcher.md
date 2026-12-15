---
type: UI Contract
title: Flower turn submission, outbox and input recall
tags: [ui, flower, composer, commands]
lifecycle: contract
reviewed_at: "2026-12-14"
---
# Summary

The immutable transport outbox captures text/resources before asynchronous storage/admission. Published SteerAck/SendAck and canonical summaries own execution identity; HTTP/RPC need no post-commit history read. Observation independently supplies presentation, while drafts and uncertain command recovery retain exact request identity.

# Contract

## Submission

An empty composer offers Resume only for a Floret-confirmed stopped execution. Freeze displayed thread/turn/run/settings revision; wait for model/effort edits. Start a new turn using current model/effort and source restrictions, preserving source and sending no user message. Stale revision requires refresh and another click; exact accepted target still identifies one admission. Drafts/files/references take Send priority. Empty Enter and reconnect never resume. Unconfirmed effects have separate **Inspect and continue**.

Enter/Send → `SteerAck`: idle starts; active guides same execution at steering boundary. Cmd+Enter (macOS)/Ctrl+Enter → queued `SendAck`; Shift+Enter newline; IME never submits. Localize both modes. Both adapters preserve frozen `submission_mode`; legacy defaults queued. Structured answer, approval, slash and inline edit are distinct. Send now uses `SteerQueued` on exact queued item with its idle configuration. Release preparation only on confirmed consumption; `LookupSteer` reconciles across cancellation/restart. Floret v7.116.0 withdraws pending authorization, retaining dispatched tools, Stop, restrictions and deadlines. `tools.YieldSignal` releases terminal waits, not processes.

Submitting a structured answer immediately returns the composer to ordinary text entry while its receipt is pending. Keep the frozen answer in its transcript receipt and the next draft in the ordinary draft; do not submit that draft until the answer is confirmed. A new canonical question or approval takes precedence. Definite failure restores the original answer surface without replacing the next draft; uncertain outcomes retain confirmation status and never replay automatically.

Reject missing, duplicate, invalid or conflicting IDs; legacy RPC alone fills omissions. Goals share outbox. Stage resources for authorized root before empty-thread admission. Unknown effects cannot replay. Localize `floret_context_prefix_drift`, preserve results and offer restoration/explicit Retry after canonical confirmation. Floret owns repair/history/work.

**View execution result** reads the authorized failed turn without executing. Show exit only for Floret-completed work matching the unknown invocation and terminal snapshot's process/tool/thread/turn/run. Exit describes process, not tool outcome; separate bounded output reads cannot change either. **Inspect and continue** is a new explicit request.

### Immediate send feedback

Idle Enter and explicit queue use bounded Floret admission. The product verifies writable settings and request identity before admission. Slow send diagnostics separate scope and lock acquisition, replay lookup, settings, input and rules, authority persistence, canonical admission and receipt bookkeeping. Correlate by run with the provider HTTP write to measure local dispatch.

Freeze text/refs/files before storage/HTTP and paint pending row immediately. One ordered outbox supports overlap. Consume only submitting draft. Live confirmation releases next command and overrides late receipt/error. Keep one row/section identity through publication, staged preview and reserved image geometry. Applied steering needs no label; queued work stays in dock.

`createFlowerSendMotion` gives explicit sends, Send now, private questions, child guidance and structured answers one 160 ms opacity transition on the bubble and attachments. Preview and published rows share a deadline by request identity. Keep history, toolbars and later delivery updates static. Reduced motion and forced colors skip the transition.

`flowerScrollTail` owns vertical movement across all hosts. Pace the net distance after the composer shrinks, retarget the same motion as the reply grows, and correct native scroll clamping before painting a shorter settled reply. Reveal structured answers on the first paint. User scrolling interrupts follow.

For Send now use same transcript/outbox bound to original thread/item, never launch a new message. Hide dock duplicate while pending; preserve refs/files. Dismissing failed local row reveals remaining canonical item. Rejection/uncertainty retains input and exact per-row Retry (explicit queue in dock). 5xx grants neither rejection nor new ID. Copy/restore/remove do not send. Localize unavailable workspace without paths. Prepare canonical authority once; full model history gates execution, not paint.

Send/Latest supersedes stale history/body/anchor demand with bounded tail interest in the existing viewport. Pre-admission reads cannot confirm. Running alone cannot resume follow. Show completion immediately; later reading/navigation wins. Read recovery never resends.

### Restored data and preserved inputs

Capture storage generation even while paused. Rejected input stays copyable/restorable. New Send never resumes old effect/approval.

### Context preview presentation

Focus insertion and raise draft above source. Mobile files use modal band; Ask/inspector above, command menu higher. `FlowerContextPreviewWindow` serves launcher/draft/canonical snapshots. Launcher owns I/O/order/URL, Flower validity. Markers preserve input; Escape closes preview first.

## Input recall

Only selected thread's canonical ordinary user text. Unmodified Up in exactly empty textarea recalls newest; whitespace is nonempty. Change thread resets browsing, retains drafts. Context PromptCard has caret/no placeholder; ordinary composer keeps localized placeholder. Never recall metadata, secrets, structured answers or resources. Recall does not mutate or send. Scope, availability, candidate or external draft changes end browsing without overwriting text.

## Latest sent message editing

[Inline editing](flower-message-editing.md) owns original-row draft, resources, revision and retry. Bottom draft stays independent.

# Boundaries

Outbox owns unconfirmed browser input, identity and presentation, not canonical queue, interaction, effect, turn, thread or Agent. Secret answers bypass it. Confirmation/terminal cleanup removes transport state, never creates another durable command.

# Evidence

FlowerContextPreviewWindow,flowerInputHistory tests,sendLatest browser regressions and built check-flower-send-latest.mjs cover both adapters/wire,immediate paint,ordering/reading,recovery and English/Chinese/reduced motion.
