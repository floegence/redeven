---
type: UI Contract
title: Flower references, origin context and canonical admission
tags: [ui, flower, composer, references, floret]
lifecycle: contract
reviewed_at: "2026-12-14"
---
# Summary

Connection-local chips preserve ordered references until Send. Pages add no hidden context. References grant no authority. [Tool runtime](../ai/ai-tool-runtime.md#runtime) owns MessageReference/context admission. Freeze origin before focus changes. Preserve drafts and retry identity.

# Contract

## Reference drafts

File search uses the actual cwd, a bounded list for private scratch and no filesystem search for unplaced drafts. A collapsed caret can trigger `@` at the start or after whitespace outside IME composition. [Project role drafts](../architecture/project-interaction.md) with linked roots also accept an adjacent CJK character or common CJK punctuation and can offer roots without a cwd. Repository matches precede ordinary paths and deduplicate the same directory. Selecting one by click, Enter or Tab creates a directory reference without sending. Bound matches and layout, retry root errors and skip inaccessible children within limits. Fence picks by draft, scope, engagement and editability. The `file_path` mapper authorizes. Reauthorize queued Thread/Queue/Reference and use canonical reads after outbox cleanup.

## Origin page

Right-click and keyboard menus cover the active transcript, including table cells, links, message edges and background. Keep eligible New and Side Ask actions alongside the target's copy, link and quote actions. In an ordinary transcript, New Ask opens a draft with the selected passage and its source thread as independently removable references. The thread reference carries the source ID and captured title. Without a selection, the draft contains just the thread reference. An ineligible selection opens an empty draft. Private New Ask carries only an explicitly selected eligible passage. Side Ask in a private panel focuses its composer or adds a local quote with a comment. Opening any of these destinations leaves Send to the user.

Private and parent composers use the same draft coordinator and transfer the submitted text revision and references to the send operation. The editor accepts the next draft while a receipt is pending. A private first receipt carries this draft into the admitted child. An uncertain send keeps its exact payload and has its own retry action. A definitive rejection restores input only into an empty editor. Each conversation owns its files and scroll.

Parent and private transcripts share the handoff from live replies to published rows. Reopening a child reads its admitted queue from its own observer. A queued row shows its input and status until execution takes it. Bounded text keeps its source offsets across chunks. Complete assistant replies render automatically in the same reader. [Publication and retry](flower-streaming-stability.md)

For a follow-up, the child's authorized queue or published input can confirm the frozen request ID before its HTTP receipt arrives. This releases the next draft for sending. A late transport error cannot restore an already admitted request. The first send still needs its scoped receipt to identify the newly created child.

Both editors keep input method composition and Shift+Enter in the draft. For an existing conversation, Enter and the Send button request steering. Ctrl+Enter or ⌘+Enter requests queueing. Retrying a frozen follow-up retains its original mode.

Quote pairs one settled body's selection with an editable comment in a removable chip. Keep existing text/files; number refs with their comments at Send. New opens an unsent card with the selection. Capture only authorized visible text (terminal: current screen), not hidden resources/replacement editor. Activity captures only explicit New/open without selection, including close reversal. Navigation/existing threads add nothing; automatic refs never enable empty Send. Share presentation, not authority.

Side Ask freezes selection and SHA-256 of full published UTF-8 text. Adjacent loaded parts of one body may be selected. Read whole source by published identity/revision on action, not on menu open. First Send captures committed parent history. Show admitted question in child until its published row renders. Parent header reopens independent panel, full width when narrow. Close releases observer; reopen reauthorizes. In child, Quote and ordered comments stay local, Send freezes them with key. New Ask exports text only. No nested side or cross-resource/message selection. [Membership](../ai/flower-thread-fork-coordination.md#parent-scoped-membership) · [Read confirmation](flower-read-state.md)

## Global Ask Flower

Floe chooses nearest declared source/keyboard owner across portals, no fallback page. Palette/Mod+Shift+J accepts valid or empty source; open creates nothing, repeat focuses. Retarget replaces auto refs/capture, preserves text/model/manual files. Pending/unknown Send locks target; new editable target gets new key.

`FlowerContextSource` binds bounded preview/send text; resource change, not geometry, fences screenshot. Retry keeps command/staging. Answers never auto-capture. Desktop child exposes credential-free title/URL, no shell IPC. Exclude external apps; opaque embeds expose host facts only. Automation gets removable workflow snapshot, Tessiven version/object. Wait for pending selection/submission; only admission clears refs.

### Web Service identity

Managed snapshot binds `managed_web_service`, `runtime_ref`, `owner=managed_service`, exact `resourceId` and allowlisted deployment/status/cwd/port. Workspace is not install/source cwd. Manual `port_forward` distinct; names confer no authority.

### Explicit screenshots

Camera only. Cancel/error/retarget fence capture and retain draft. Desktop validates WebContents/region/privacy/PNG before/after. Browser requires exact picker/Region Capture, drains pre-crop frames and checks fresh crop rate. Release tracks/frames. Hide then restore prompt before encoding. Pixels grant no DOM access or redaction guarantee.

## Reference previews and thread references

Frozen text selectable/scrollable with error/truncation. Release image URLs on close/replace/dispose; bound other media. Header identifies target/close/navigation. Thread menu appends without selection/send. Serialize identity, not path. [Thread tools](../ai/flower-thread-queries.md) authorize; draft owns dedupe/remove/recovery.

## Context actions

Validate ordered refs/`UserInput.Context` before serialization. Reject forged/malformed/unknown, retain draft, omit unsupported fields. `assistant.ask.flower` carries target/source/presentation/items. Runtime authorizes route independently for file path, terminal selection, process and bounded Git/Environment snapshots. Confirm absence. Authenticate author guidance. Source conversation only on first accepted new-thread Send when explicitly provided. [Frozen annotation](../ai/flower-plugin-generation.md#visual-revision) can be repaired text-only, independent of composer. Active work queues in durable outbox.

## Context-menu discovery

Freeze target/anchor/selection. Name each Flower destination. Transcript space: New references current thread, Side opens child draft. List title: New references that row. Other pages share one Ask. Portals stack above cards. Shell menus survive scroll. Native checks owner. Remote pixels/foreign frames use host chrome.

# Boundaries

Refs/search/labels cannot change cwd/routing/permissions/upload owner. Floret owns history; companion/outbox own placement/admission recovery.

# Evidence

check-ask-flower-previews.mjs uses a scripted provider. check-ask-flower-resources.mjs compares real model/preview/canonical/provider for same-name resources with in-memory credentials. Composer/context/native/browser and flower_file_context_integration tests cover scope/restart. Automation final-adapter tests cover embedded refs.
