---
type: UI Contract
title: Redi terminal activity presentation
tags: [ai, flower, terminal, presentation]
lifecycle: contract
reviewed_at: "2026-12-22"
---
# Summary

Render canonical Floret Activity with host labels and safe details even for writes/empty reads. Keep disclosure/scroll ephemeral. Never expose stdin, private paths or effect internals, invent lifecycle or treat omitted output as an empty frame with nonzero first sequence. It is pending.

# Contract

## Shared shell controls

Key lazy status by thread. Switching preserves Activity and composer without replaying workspace animations.

[Shared terminals](../ai/terminal-tool-runtime.md#shared-interactive-shells) accept interleaved user and Redi input. Show one sharing switch. Respect thread and Project permissions. Stop before private input. Earlier observations remain. Confirm shell termination. Closing a pane preserves sharing. Existing terminals exclude scrollback.

While the [sidebar](../../internal/envapp/ui_src/src/ui/widgets/TerminalSessionNavigator.tsx) shows a Redi badge, omit the passive unread dot and its space. Preserve unread state, accessible descriptions, live output and explicit input requests.

Header, sidebar and menu Ask Redi resume the linked draft/thread in place. Dock one pane in four directions. Follow the source [screen and selection](flower-composer-references.md#terminal-snapshots) until Send. History may attach running work. Selection quotes into open chat independently of sharing.

The [pane](../../internal/envapp/ui_src/src/ui/widgets/TerminalRediPane.tsx) shares drafts, composer, transport, transcript and approvals. Isolate loading, use terminal palette and animate only content. Project drafts retain source through assignment until deliberate navigation. Reconnect exact session and confirmed thread only. Layout grants nothing.

A screen excerpt alone never enables sharing. Keep Stop effective through subsequent messages and new drafts until explicit consent.

[Retry](../../internal/ai/shared_terminal_retry.go) requires fresh consent even after preparation failure. HTTP 409 `TERMINAL_RETRY_REQUIRED` carries failed turn/run IDs and eligible project terminals. [Show](../../internal/flower_ui/src/FlowerTerminalRetry.tsx) access and restrictions. Preselect only live original. Confirm, omit once or dismiss. Recheck execution, caller, project, permissions and instance. Reserve anew. Input requires original intent and fresh observation. Preserve results without replay.

[List](../../internal/envapp/ui_src/src/ui/widgets/ThreadTerminals.tsx) in floating status. Activity and splits reveal exact pane without changing grid, keyboard or grant. Only full conversations open mirrors. Project/thread links confer no access and outlive grants until shell closure, thread deletion or shutdown. Authorize idle previews separately. Open busy shells via active thread.

Fit the existing grid in a mirror. Recheck owner, turn, instance and revision after waiting. Click or keyboard-activate the grid to open a live [view](../../internal/envapp/ui_src/src/ui/widgets/StandaloneTerminal.tsx). Only its focused controller resizes the PTY. Mirrors follow. Losing control, access or connection retires input without reacquisition. A turn ending preserves the window. Revocation or thread switch closes a shared window.

Mark shared terminals in the header and sidebar. Distinguish active, shared between turns, unavailable this turn, stopped and in use elsewhere. Stop revokes access immediately. Keep linked shells navigable. Offer explicit re-sharing or transfer to a linked conversation when available. Recheck each shell on the next ordinary message from any client. Deleting a layout removes its view alone. Retiring rows retain the last layout until disposal. Actions check the live catalog.

On disclosure load confirmed frame or exact Redi input by thread/turn/run/call. Preserve physical rows and structured results. Label partial observations with the recorded row range, including legacy truncation. Distinguish history page length from live height. Report reduced styling and omitted graphics separately. Never fill gaps from a newer frame. Link only that catalog session. Human keys stay on terminal stream. Echoed output may be shared. The following rules govern command tools.

## Terminal facts

Prefer Floret’s merged `ActivityItem.presentation` label/description with typed operation fallback. Keep independent five-line viewport. Hydrate small fields before polling/installing sequence. For large fields read source-bound ranges and acknowledge watermark before deltas. Preserve output and selection.

Since v7.95.0 atomic reads bind bytes, sequence, process and deferred source. Never pair bytes with newer summary ranges. Update status independently. Verify identity/range before publishing. Retain output on failure. Coalesce revisions in one read. Retry only explicitly or on visibility reentry/connection change. Hidden/collapsed rows never read. No extra scan, snapshot or transport.

Malformed process output stops only local polling. Offer localized read-only Retry without raw diagnosis. Canonical stream validation remains independent. Write ACKs cannot install hidden frames. Equal watermarks may fill empty or extend previous coverage but duplicate/older snapshots cannot replace newer suffixes. Limit inactive cache to 200 entries/8 MiB estimated. Pin mounted output. Coalesce metadata after 128 records preserving sequence checks. Never truncate active or canonical output.

## Output, completion and restart

Use command_run, command_read_output, command_write_stdin and command_terminate. Show separate shared terminal operations in Activity and approval. Descriptions optional except exec. Read after last returned sequence. Bound each page once at UTF-8 boundaries. Retain ≤1 MB/process and report gaps/invalid encoding.

Bind process to Floret before Start. Completion seals output/result. Send one bounded notice at provider preparation or natural idle continuation unless a final read was explicit. Preserve original model/tool scope, reasoning and budgets including cumulative run limits. Shutdown bars execution, reaps owned processes and saves observations before closing Floret. Abnormal exit leaves effects unknown. Never replay, resend stdin or adopt PIDs. Authorize sealed pages by thread/process. Update original Activity from canonical presentation.

## Interaction boundary

Desktop and Env App count inspectable yielded commands across runs in the selected chat’s upper-right status. Shared local history alone grants Cloud no inventory. Card shows elapsed time and offers explicit output read. Confirm Stop with fresh write authority and matching thread/run/process. Report uncertainty. On disclosure page earlier activity, changes and references via bounded public Floret items. Show recorded line counts and available bounded diff. Source reveals original item.

[Disclosure](flower-activity-interaction.md) owns triggers, choices, animation, follow and floating controls. Show approval only in its dock and remove on decision. Since v7.103.0 unknown status retains count, localized warning and history outside successful/active sequences. Stop polling. Never infer success or retry authority.

# Boundaries

Present safe details only. Preserve Floret status, order, persistence, acknowledgements, audit and settlement.

# Evidence

- [Retry tests](../../internal/ai/shared_terminal_retry_test.go) cover history, restart, access changes and upstream outage after confirmed PTY write. [HTTP](../../internal/codeapp/appserver/terminal_retry_test.go) and [browser](../../internal/envapp/ui_src/src/ui/FlowerSurface.terminalRetry.browser.test.tsx) cover confirmation/cancellation.

- [Shared terminal acceptance](../../internal/envapp/ui_src/scripts/checkSharedTerminal.mjs) checks model/browser parity, interleaved input, revocation, offline work, cancellation and cold restart. [First send](../../internal/envapp/ui_src/scripts/sharedTerminalModel.mjs) samples both rendered frames and DOM state for transcript gaps, composer loss and duplicate messages.

- `redeven:internal/envapp/ui_src/src/ui/flower/envLocalFlowerSurfaceAdapter.ts` - Source.
- `redeven:internal/ai/command_activity_test.go` - Tests.
