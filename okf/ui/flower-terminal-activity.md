---
type: UI Contract
title: Redi terminal activity presentation
tags: [ai, flower, terminal, presentation]
lifecycle: contract
reviewed_at: "2026-12-20"
---
# Summary

Redi renders canonical Floret Activity with host task labels and safe details for every terminal operation, including writes/empty reads. Disclosure/scroll are ephemeral; no stdin/private paths/effect internals or invented lifecycle. An omitted output field is pending content, never an empty canonical frame with a nonzero first sequence.

# Contract

## Shared shell controls

In the Environment UI, isolate lazy terminal status loading to the keyed thread control. Loading a different thread must not suspend the Activity, detach the composer or replay workspace entrance animations.

[Shared shells](../ai/terminal-tool-runtime.md#shared-interactive-shells) use the ordinary Terminal surface. Opening it never takes the keyboard. The user can resize while Redi controls input, take over while keeping observation enabled, hand input back or stop sharing. Stop before entering private information. Previously delivered observations remain part of the conversation. The header offers four directions directly. Ask again to move the same pane. A terminal selection routes to the open conversation. The history menu can attach a running task explicitly. Sending with the shell attached requests input for this turn when the shell and task allow it. Removing the target sends a normal message. Closing a chat pane leaves sharing and the PTY intact. Stop revokes observation and input, while ending a shared terminal requires confirmation. The header remains available for takeover. Existing terminals have no history access.

[Retry](../../internal/ai/shared_terminal_retry.go) treats a saved terminal attachment as a request for fresh consent. This also covers older replies that repeatedly failed during preparation. Before starting a turn, the server returns HTTP 409 with `TERMINAL_RETRY_REQUIRED`, the failed turn and run IDs, and eligible terminals in the same project. The [dialog](../../internal/flower_ui/src/FlowerTerminalRetry.tsx) can preselect only the original live terminal. Show its access level and explain unavailable, busy or restricted targets. Confirm sharing for this retry or continue without a terminal. Dismissal starts nothing.

Confirmation rechecks the failed execution, caller, project, permissions and live session. Input requires the original input intent and current keyboard permission. Only a new reservation can authorize observation. Keep prior tool results, require a fresh observation before input and never replay keystrokes automatically. Retrying without sharing drops the attachment from the new request alone.

The [embedded conversation](../../internal/envapp/ui_src/src/ui/widgets/TerminalRediPane.tsx) uses the normal composer, draft coordinator, transport, transcript and approval overlays. Project drafts retain their terminal when assigned a thread and detach on intentional navigation. Reconnecting uses the exact session and confirmed thread. Loading a layout never authorizes access. The conversation has its own loading boundary and uses the live terminal palette. Only its content animates.

Ask Redi is the single terminal menu, sidebar and header action. It continues the linked draft or thread in the terminal placement, never the global launcher. No selection means no implicit text copy. A deliberate selection travels once as an editable draft reference, independently of live screen permission.

Ask Redi requests the maximum access the conversation and shell allow at submission. New ordinary drafts default to Full Access with an attached shell and use normal defaults otherwise. Explicit draft choices, existing thread policy and project roles take precedence.

[Thread terminals](../../internal/envapp/ui_src/src/ui/widgets/ThreadTerminals.tsx) lists sessions only in the floating conversation status sheet. A terminal split uses the same sheet with the source sharing switch between turns. Selecting a shell there or in Activity highlights its exact pane and reveals a hidden session through workspace navigation. Keep the visible grid, keyboard owner and grant unchanged. Only the full conversation opens a mirror. Conversation status also lists the user's linked Floeterm sessions in the selected project and thread. Each successful grant links the exact live shell until shell closure, thread deletion or service shutdown. Several threads can link to one shell. These links confer no model access. A user can reopen an idle shell through its separately authorized catalog preview and explicitly operate it. An occupied shell is controlled from its active thread. The live window starts as a fitted mirror. Its screen request rechecks the owner, turn, session object and grant revision after waiting. Reading, maximizing or closing a mirror leaves geometry and observation references intact.

Take over (or Use here when the human already owns input) rotates the grant before opening an independent [Floeterm view](../../internal/envapp/ui_src/src/ui/widgets/StandaloneTerminal.tsx) on the same authorized shell. Only that window claims focus. Its controller drives real PTY dimensions during resize. Other views follow the canonical frame. Losing the controller, grant, client or connection retires the floating input surface without automatic reacquisition. Closing leaves the keyboard with its current owner. Revocation, task end and thread switches retire the window.

Show an animated Redi mark for control. Deleting a layout removes its view alone. Retiring rows retain the last layout until disposal. Actions check the live catalog.

The waiting notice follows live keyboards across reconnects. Separate pausing from waiting. Show only a count and a direct return action above the composer. Individual returns live beside the name and disambiguating suffix in status. Return all captures the original waits and revisions, confirms each keyboard independently and stops on failure. Only the last release allows continuation. Offer extension in the last five minutes.

Stop and confirmed shell exit remove that wait automatically, even when the split is hidden. Never ask the user to resolve an unavailable keyboard. Status keeps a live stopped shell for navigation and can offer a fresh grant to the same connected turn. Ending a shell reports closure through the Runtime. Closing a view, preview or foreground application leaves the shell intact.

For an input-capable turn, drain input through the actual controller at its last applied size. Confirm the same epoch and generation. Never claim focus, replay unconfirmed input or infer command completion. A closed viewer can leave a vacant keyboard. The server verifies vacancy and wait identity before return. Require fresh observation after handback.

Shared tool Activity loads the confirmed observation or the exact Redi input on disclosure by thread, turn, run and tool call. Keep physical text rows and the saved structured result. The live link targets the exact session in the corresponding catalog. A missing target must never create a substitute. Human keystrokes stay on the terminal stream. Echoed output can be visible in a shared screen. The following command-specific rules concern the separate command tools.

## Terminal facts

Floret merges results into stable `ActivityItem.presentation`. Prefer its label/description; fall back by typed operation. Keep the independent five-line viewport. Hydrate small fields before polling/installing sequence. For large fields, read source-bound ranges and acknowledge watermark before adding deltas. Preserve output and selection.

Since v7.95.0 atomic activity reads bind bytes, sequence, process and deferred source. Never combine accepted bytes with a newer summary range. Status updates independently. Check identity/range before publishing; failure retains prior output. Coalesce revisions in one read; retry only on explicit request, visibility reentry or connection change. Hidden/collapsed rows do not read. No extra scan, transcript snapshot or transport.

Malformed process output stops local polling; offer localized read-only Retry, no raw diagnosis. Other streams continue; canonical stream validation still fails at its own boundary. Write ACKs cannot install hidden frames. Equal watermark may fill empty or extend earlier coverage; duplicate/older snapshots cannot replace newer live suffix. Inactive cache ≤200 entries/8 MiB estimated. Pin mounted output until release; coalesce metadata after 128 records without weakening sequence checks. Neither active nor canonical output is truncated by cache limits.

## Output, completion and restart

Keep terminal_exec/read/write/terminate. Read/write/terminate descriptions are optional. Read after last returned sequence. Bound each page once at UTF-8 boundaries. Retain ≤1 MB/process; report gaps/invalid encoding.

Bind process identity to Floret before Start. Confirmed completion seals output/result; one bounded notice in provider preparation or natural idle continuation. Explicit final read suppresses duplicate delivery. Keep execution's original model/tool scope/reasoning/budgets, including cumulative run limits. Shutdown bars new execution, reaps owned processes and persists observations before closing Floret. Abnormal exit leaves effects unknown: no replay, stdin resend or PID adoption. Read sealed pages by authorized thread/process. Update original Activity from canonical presentation.

## Interaction boundary

Desktop and Env App show the selected conversation's status in the upper-right header. Its count covers yielded commands the caller can inspect across runs. Cloud access to a shared local history alone exposes no process inventory. Opening the card shows elapsed time and permits an explicit output read. Stopping one command requires confirmation, fresh write authority and the same thread, run and process. An uncertain stop is reported to the user. Historical changes and references use bounded public Floret item pages on disclosure. A change shows recorded line counts and a bounded diff when available. The source action reveals the original item. Earlier activity is paged on demand.

[Disclosure](flower-activity-interaction.md) owns triggers, manual choices, animation, following and floating controls. Approval appears only in its dock, not row badges, title, labels, tooltips, details or history after decision. Since v7.103.0 unknown status keeps its count, localized warning and historical pages, outside successful/active sequences. Unknown stops polling; it neither proves success nor authorizes retry.

# Boundaries

Designed details, not a payload inspector. Presentation never changes Floret status/order/persistence, acknowledgements, audit or settlement.

# Evidence

- [Retry tests](../../internal/ai/shared_terminal_retry_test.go) cover historical failures, restart, access changes and a confirmed PTY write followed by an upstream outage. [HTTP](../../internal/codeapp/appserver/terminal_retry_test.go) and [browser](../../internal/envapp/ui_src/src/ui/FlowerSurface.terminalRetry.browser.test.tsx) tests cover confirmation and cancellation.

- [Shared terminal acceptance](../../internal/envapp/ui_src/scripts/checkSharedTerminal.mjs) compares the model and browser, exercises ownership transitions, offline work, cancellation and cold restart.

- `redeven:internal/envapp/ui_src/src/ui/flower/envLocalFlowerSurfaceAdapter.ts` - Source.
- `redeven:internal/ai/terminal_activity_test.go` - Tests.
