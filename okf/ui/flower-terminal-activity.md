---
type: UI Contract
title: Redi terminal activity presentation
tags: [ai, flower, terminal, presentation]
lifecycle: contract
reviewed_at: "2026-12-21"
---
# Summary

Redi renders canonical Floret Activity with host task labels and safe details for every terminal operation, including writes/empty reads. Disclosure/scroll are ephemeral; no stdin/private paths/effect internals or invented lifecycle. An omitted output field is pending content, never an empty canonical frame with a nonzero first sequence.

# Contract

## Shared shell controls

Key lazy status loading by thread. Thread switches must not suspend Activity, detach the composer or replay workspace animations.

[Shared shells](../ai/terminal-tool-runtime.md#shared-interactive-shells) retain typing and resizing. Show collaboration or protected user input. Offer explicit release, view only, pause and Stop. Stop before private input. Prior observations remain. Confirm shell termination. Closing a pane preserves sharing. Existing shells exclude scrollback.

Ask Redi from header, sidebar or menu continues the linked draft or thread in place. Freeze the [quote](flower-composer-references.md#terminal-snapshots) before docking. Four directions move one pane. History can attach a running task. Selection actions quote into the open conversation. Quoting and live sharing are independent.

The [pane](../../internal/envapp/ui_src/src/ui/widgets/TerminalRediPane.tsx) shares standard drafts, composer, transport, transcript and approvals. Isolate loading, follow the terminal palette and animate content only. Project drafts retain their source on thread assignment and detach on deliberate navigation. Reconnect only the exact session and confirmed thread. Layout grants nothing.

Offer shared input or view only within thread and Project permissions. New ordinary drafts default to Full Access with a shell and normal defaults otherwise. Detach for chat only.

[Retry](../../internal/ai/shared_terminal_retry.go) needs fresh consent even after preparation failure. Return HTTP 409 `TERMINAL_RETRY_REQUIRED` with failed turn/run IDs and eligible project terminals. [Show](../../internal/flower_ui/src/FlowerTerminalRetry.tsx) access and restrictions. Preselect only the live original. Confirm, omit once or dismiss. Recheck execution, caller, project, permissions and instance. Reserve anew. Input requires original intent and fresh observation. Preserve results without replay.

[List](../../internal/envapp/ui_src/src/ui/widgets/ThreadTerminals.tsx) in floating status. Splits show the source switch between turns. Activity and splits reveal the exact pane without changing grid, keyboard or grant. Only full conversations open mirrors. Project/thread links outlive grants until shell closure, thread deletion or shutdown. Links grant nothing. Authorize idle previews separately. Open busy shells via their active thread.

Open a fitted read-only mirror. Recheck owner, turn, instance and revision after waiting. Viewing preserves geometry and references. Use here opens an independent [view](../../internal/envapp/ui_src/src/ui/widgets/StandaloneTerminal.tsx) without pausing. Take over pauses a writing task. The controller resizes the PTY. Mirrors follow. Losing control, grant or connection retires input without reacquisition. Closing preserves keyboard ownership. Revocation, turn end or thread switch closes the window.

Show an animated Redi mark for control. Deleting a layout removes its view alone. Retiring rows retain the last layout until disposal. Actions check the live catalog.

Track pausing and waiting across reconnects. Show count and return above the composer. Offer individual returns beside distinct names in status. Return all verifies original waits, revisions and keyboards individually, stopping on failure. Resume after final release. Offer extension in the last five minutes.

Stop or confirmed exit retires hidden waits too. Keep stopped shells navigable with optional regrant to the connected turn. Runtime reports closure. Views, previews and foreground programs may close without ending the PTY.

Drain the controller at its applied size and confirm epoch and generation. Never claim focus, replay input or assume completion. Returning a vacant keyboard requires verified vacancy and exact wait. Observe anew.

On disclosure load the confirmed frame or exact Redi input by thread, turn, run and call. Preserve physical rows and structured results. Link only to that catalog session. Human keys stay on the terminal stream. Echoed output may be shared. The rules below concern command tools.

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
