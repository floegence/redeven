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

[Shared shells](../ai/terminal-tool-runtime.md#shared-interactive-shells) open in Terminal without taking input. Allow resize during Redi control, takeover from the header with observation, handback and Stop. Stop revokes both permissions. Stop before private input. Prior observations remain. Ending a shared shell needs confirmation. Closing a chat, preview or foreground application preserves the PTY. Closing a pane preserves sharing. Existing shells grant no scrollback access.

Ask Redi from header, sidebar or menu continues the linked draft or thread in place. Freeze the [quote](flower-composer-references.md#terminal-snapshots) before docking. Four directions move one pane. History can attach a running task. Selection actions quote into the open conversation. Quoting and live sharing are independent.

The [pane](../../internal/envapp/ui_src/src/ui/widgets/TerminalRediPane.tsx) shares standard drafts, composer, transport, transcript and approvals. Isolate loading, follow the terminal palette and animate content only. Project drafts retain their source on thread assignment and detach on deliberate navigation. Reconnect only the exact session and confirmed thread. Layout grants nothing.

Send requests the maximum permitted shell access for that turn, including input when allowed. New ordinary drafts default to Full Access with an attached shell and normal defaults otherwise. Respect explicit choices, thread policy and Project roles. Detach to send without live access.

[Retry](../../internal/ai/shared_terminal_retry.go) of saved attachments, including past preparation failures, requires fresh consent. Before launch return HTTP 409 `TERMINAL_RETRY_REQUIRED` with failed turn/run IDs and eligible project terminals. [Show](../../internal/flower_ui/src/FlowerTerminalRetry.tsx) access and reasons for unavailable, busy or restricted targets. Preselect only the original live shell. Confirm sharing, omit it for this request alone or dismiss without starting. Recheck execution, caller, project, permissions and session. Only a new reservation permits observation. Input needs original intent, current permission and fresh observation. Keep prior results. Never replay keys automatically.

[List sessions](../../internal/envapp/ui_src/src/ui/widgets/ThreadTerminals.tsx) only in floating status. Splits show the source switch between turns. There and in Activity, highlight the exact pane or reveal it via navigation, preserving grid, keyboard and grant. Only full conversations open mirrors. Each grant links the user's live shell to the selected project and thread until closure, thread deletion or shutdown. Several threads can link without model access. List links in status. Operate idle shells via separately authorized catalog previews and busy shells via their active thread.

Open a fitted read-only mirror. Recheck owner, turn, session object and grant revision after waiting. Viewing, maximizing or closing preserves geometry and observation references. Take over or Use here rotates the grant before focusing an independent [view](../../internal/envapp/ui_src/src/ui/widgets/StandaloneTerminal.tsx) on that shell. Its controller resizes the PTY. Mirrors follow the canonical frame. Losing control, grant, client or connection retires floating input without reacquisition. Closing preserves keyboard ownership. Revocation, task end or thread switch retires the window.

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
