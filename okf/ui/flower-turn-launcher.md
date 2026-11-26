---
type: UI Contract
title: Flower turn submission, outbox and input recall
tags: [ui, flower, composer, commands]
lifecycle: contract
reviewed_at: "2026-11-22"
---
# Summary

The immutable transport outbox captures text/resources before asynchronous storage/admission. Published SteerAck/SendAck and canonical summaries own execution identity; HTTP/RPC need no post-commit history read. Observation independently supplies presentation, while drafts and uncertain command recovery retain exact request identity.

# Contract

## Submission

An empty composer offers the Resume icon only for Floret-confirmed stopped executions. Bind the click to the displayed thread, turn, run and saved settings revision. Wait for model and reasoning edits to finish. Resume freezes the current thread model and reasoning for the new turn, preserves the source turn and its tool restrictions, and never sends a user message. A stale settings revision requires refresh and another explicit click; an already accepted target still identifies one admission. Drafts, attachments and references retain Send priority. Empty Enter and reconnect do not resume. Unconfirmed effects retain **Inspect and continue** separately.

Enter/Send uses `SteerAck`: idle starts; active guides the same execution at the steering boundary. Cmd+Enter (macOS)/Ctrl+Enter queues `SendAck`; Shift+Enter adds newline; IME never submits. Localize both modes. Frozen `submission_mode` crosses both adapters and defaults to queued for legacy callers. Structured answers, approvals, slash and inline edits are separate. Queue Send now uses `SteerQueued` on the exact item, preserving its idle configuration; release preparation only on confirmed consumption. `LookupSteer` reconciles consumed commands through cancellation/restart. Published Floret v7.116.0 withdraws pending authorization but preserves dispatched tools, Stop, restrictions and deadlines. `tools.YieldSignal` releases terminal waits while their process owner continues.

Reject missing/duplicate/invalid/conflicting IDs (only legacy RPC fills missing). Goals share outbox. Stage resources for the authorized root before empty-thread admission. Unknown effect outcomes cannot replay. Localize `floret_context_prefix_drift` with restoration and explicit Retry after canonical confirmation; retain results. Floret owns repair/history/work, not another product lifecycle.

For an unconfirmed effect, **View execution result** reads the authorized turn failure without starting a turn. Show a terminal exit only when Floret identifies completed work for that exact unknown invocation and the terminal snapshot verifies the same process, tool, thread, turn and run. The exit code is a process fact, not confirmation of the tool result. Read output separately in bounded process pages; missing output never changes the exit or the turn outcome. **Inspect and continue** remains a separate explicit new request.

### Immediate send feedback

Capture text/references/attachments before storage or HTTP and immediately render the pending row. One ordered outbox supports overlapping requests; each freezes identity/payload and consumes only its draft. Live confirmation releases the next request and overrides late receipt/error. Preserve one row/section identity through live/receipt/history, with staged preview and reserved image geometry. Applied steering needs no extra label; queued work belongs in dock.

Send now uses this same transcript/outbox, bound to thread and queue item. Hide its dock duplicate while pending; preserve references/attachments. Never promote via new-message launch. Dismissing a failed local row reveals any remaining canonical item. Rejection/uncertainty retains captured input and per-row recovery (explicit queue in dock); 5xx is not rejection or new-ID authority. Retry exact command; copy/restore/remove never sends. Localize unavailable workspace without paths. Canonical authority is prepared once; full model history gates execution, not paint.

Send/Latest installs bounded tail interest, superseding stale history/body/anchor requests without a second viewport owner. Pre-admission reads cannot confirm commands. Running alone cannot resume follow; completion appears immediately. Later reading/navigation wins over late preparation. Read recovery never resends.

### Restored data and preserved inputs

Capture storage generation even when paused. Rejected input stays copyable/restorable. Explicit new Send never resumes an old effect or approval.

### Context preview presentation

Focus existing insertion and raise draft above source; mobile files use modal band, Ask/inspector higher below command menu. `FlowerContextPreviewWindow` shares preview for launcher/draft/canonical snapshots. Launcher owns I/O/order/URL; Flower owns validity. Markers preserve input; Escape closes preview first.

## Input recall

Only selected-thread canonical ordinary user text,never metadata/secrets/structured answers. Unmodified Up in exactly empty textarea recalls newest; whitespace is nonempty. Thread change resets browsing,retains drafts. Context PromptCard has caret/no placeholder; ordinary composer retains localized placeholder. Recall restores no resources/mutation/submission; scope/availability/candidate/external-draft change ends browsing without overwriting text.

## Latest sent message editing

[Inline editing](flower-message-editing.md) owns separate original-row draft/resources/revision. Bottom draft stays intact; opening/canceling never stops or jumps. Unknown submission keeps exact Retry key.

# Boundaries

Outbox owns unconfirmed browser input/identity/presentation settings,never canonical queue/interaction/effect/turn/thread/Agent authority. Secret answers bypass it; confirmation/terminal cleanup removes transport state rather than creating another durable command.

# Evidence

FlowerContextPreviewWindow,flowerInputHistory tests,sendLatest browser regressions and built check-flower-send-latest.mjs cover both adapters/wire,immediate paint,ordering/reading,recovery and English/Chinese/reduced motion.
