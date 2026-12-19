---
type: UI Contract
title: Redi terminal activity presentation
tags: [ai, flower, terminal, presentation]
lifecycle: contract
reviewed_at: "2026-12-18"
---
# Summary

Redi renders canonical Floret Activity with host task labels and safe details for every terminal operation, including writes/empty reads. Disclosure/scroll are ephemeral; no stdin/private paths/effect internals or invented lifecycle. An omitted output field is pending content, never an empty canonical frame with a nonzero first sequence.

# Contract

## Shared shell controls

[Shared shells](../ai/terminal-tool-runtime.md#shared-interactive-shells) use the ordinary Terminal surface. Opening it never takes the keyboard. The user can resize while Redi controls input, take over while keeping observation enabled, hand input back or stop sharing. Stop before entering private information. Previously delivered observations remain part of the conversation. Choose a location from the terminal header or menu. Start with a draft, or return to the current shared conversation or the last confirmed conversation for that live terminal. The confirmation on Send applies to one turn. Chat only omits the target. The menu can explicitly attach a running task within the same scope. Collapse keeps sharing active. Stop revokes observation and input, while ending a shared terminal requires confirmation. The header remains available for takeover. Existing terminals have no history access.

The [embedded conversation](../../internal/envapp/ui_src/src/ui/widgets/TerminalRediPane.tsx) uses the normal composer, draft coordinator, transport, transcript and approval overlays. Project drafts retain their terminal when assigned a thread and detach on intentional navigation. Reconnecting uses the exact session and confirmed thread. Neither selecting a location nor a saved position authorizes access.

Ask Redi is the single terminal menu, sidebar and header action. It continues the linked draft or thread in the terminal placement, never the global launcher. No selection means no implicit text copy. A deliberate selection travels once as an editable draft reference, independently of live screen permission.

[Thread terminals](../../internal/envapp/ui_src/src/ui/widgets/ThreadTerminals.tsx) filters current grants by project and selected thread. A terminal name opens a live floating window. The authenticated screen request rechecks the precise owner, turn, session object and grant revision after waiting. Floeterm renders its current presentation without attaching a viewport, changing PTY geometry or claiming a model observation. Closing a window releases only its reader. Takeover and stopping sharing stay explicit. Revoke, end or switch thread to retire the preview.

Shared tool Activity loads the confirmed observation or the exact Redi input on disclosure by thread, turn, run and tool call. Keep physical text rows and the saved structured result. The live link targets the exact session in the corresponding catalog. A missing target must never create a substitute. Human keystrokes are never collected by this preview. Echoed output can be visible in a shared screen. The following command-specific rules concern the separate command tools.

## Terminal facts

Floret merges results into stable `ActivityItem.presentation`. Prefer its label/description; fall back by typed operation. Keep the independent five-line viewport. Hydrate small fields before polling/installing sequence. For large fields, read source-bound ranges and acknowledge watermark before adding deltas. Preserve output and selection.

Since v7.95.0 atomic activity reads bind bytes, sequence, process and deferred source. Never combine accepted bytes with a newer summary range. Status updates independently. Check identity/range before publishing; failure retains prior output. Coalesce revisions in one read; retry only on explicit request, visibility reentry or connection change. Hidden/collapsed rows do not read. No extra scan, transcript snapshot or transport.

Malformed process output stops local polling; offer localized read-only Retry, no raw diagnosis. Other streams continue; canonical stream validation still fails at its own boundary. Write ACKs cannot install hidden frames. Equal watermark may fill empty or extend earlier coverage; duplicate/older snapshots cannot replace newer live suffix. Inactive cache ≤200 entries/8 MiB estimated. Pin mounted output until release; coalesce metadata after 128 records without weakening sequence checks. Neither active nor canonical output is truncated by cache limits.

## Output, completion and restart

Keep terminal_exec/read/write/terminate. Read/write/terminate descriptions are optional. Read after last returned sequence. Bound each page once at UTF-8 boundaries. Retain ≤1 MB/process; report gaps/invalid encoding.

Bind process identity to Floret before Start. Confirmed completion seals output/result; one bounded notice in provider preparation or natural idle continuation. Explicit final read suppresses duplicate delivery. Keep execution's original model/tool scope/reasoning/budgets, including cumulative run limits. Shutdown bars new execution, reaps owned processes and persists observations before closing Floret. Abnormal exit leaves effects unknown: no replay, stdin resend or PID adoption. Read sealed pages by authorized thread/process. Update original Activity from canonical presentation.

## Interaction boundary

Desktop and Env App show the selected conversation's status in the upper-right header. Its count covers yielded commands that the Environment still owns across runs. Opening the card shows elapsed time and permits an explicit output read. Stopping one command requires confirmation, fresh write authority and the same thread, run and process. An uncertain stop is reported to the user. Historical changes and references use bounded public Floret item pages on disclosure. A change shows recorded line counts and a bounded diff when available. The source action reveals the original item. Earlier activity is paged on demand.

[Disclosure](flower-activity-interaction.md) owns triggers, manual choices, animation, following and floating controls. Approval appears only in its dock, not row badges, title, labels, tooltips, details or history after decision. Since v7.103.0 unknown status keeps its count, localized warning and historical pages, outside successful/active sequences. Unknown stops polling; it neither proves success nor authorizes retry.

# Boundaries

Designed details, not a payload inspector. Presentation never changes Floret status/order/persistence, acknowledgements, audit or settlement.

# Evidence

- [Shared terminal acceptance](../../internal/envapp/ui_src/scripts/checkSharedTerminal.mjs) compares the model and browser, exercises ownership transitions, offline work, cancellation and cold restart.

- `redeven:internal/envapp/ui_src/src/ui/flower/envLocalFlowerSurfaceAdapter.ts` - Source.
- `redeven:internal/ai/terminal_activity_test.go` - Tests.
