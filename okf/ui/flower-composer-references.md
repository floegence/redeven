---
type: UI Contract
title: Redi references, origin context and canonical admission
tags: [ui, flower, composer, references, floret]
lifecycle: contract
reviewed_at: "2026-12-21"
---
# Summary

Connection-local chips preserve ordered references until Send. Pages add no hidden context. References grant no authority. [Tool runtime](../ai/ai-tool-runtime.md#runtime) owns MessageReference/context admission. Freeze origin before focus changes. Preserve drafts and retry identity.

# Contract

## Reference drafts

Search cwd, bound private scratch results and skip filesystem search for unplaced drafts. Trigger `@` at a collapsed caret outside IME at start or after whitespace. [Project role drafts](../architecture/project-interaction.md) with linked roots accept adjacent CJK text/punctuation and offer roots without cwd. Prioritize repositories and deduplicate directories. Click, Enter or Tab adds an unsent directory reference. Bound results/layout, retry root errors and skip inaccessible children within limits. Fence by draft, scope, engagement and editability. Authorize `file_path`, reauthorize queued Thread/Queue/Reference and read canonically after outbox cleanup.

## Terminal snapshots

Ask Redi and New chat offer one quote per pristine draft. First use asks. Terminal settings store the device choice to ask, prefer selection then screen, capture only selection or disable automatic quotes. For screen capture while scrolled back, offer visible history and live screen separately. Never scan scrollback. Moving, reopening, removal and existing threads prevent automatic recapture. Explicit selection actions remain available.

Terminal and linked Project composers offer selection, screen and visible history at `@` alongside file and repository choices, even after CJK or without cwd. Resolve on click, Enter or Tab against the same source and draft. Freeze text through output and resize. Only screen previews can refresh from that source. Preserve preview and removal in narrow panes.

Deduplicate identical text per source and replace its prior screen. Limit terminal quotes to 10,000 Unicode code points per draft. Prefer whole lines from selection start or viewport end. Mark truncation and reject aggregate overflow without mutation. Automatic quotes alone cannot enable Send. Serialize each preview once as a terminal `reference_snapshot`. Keep source identity local. Preserve retry text. Validate read-only previews against the same live or published message. [Live sharing](flower-terminal-activity.md#shared-shell-controls) is independent.

## Origin page

Offer New/Side Ask alongside eligible copy/link/quote throughout right-click and keyboard transcript menus, including tables, edges and background. New Ask adds separately removable selection and thread (ID/title), thread alone without selection, nothing for ineligible selection. Private New exports only eligible selected text. Private Side focuses composer or adds local quote/comment. Never auto-send.

One coordinator transfers submitted revisions/refs while accepting new drafts. Isolate files and scroll. First scoped receipt identifies child and transfers next draft. Authorized child queue or published follow-up matching frozen ID releases next send before HTTP receipt. Ignore post-admission errors. Explicitly retry exact uncertain payload. Restore rejected input only into empty editors.

Share [publication and retry](flower-streaming-stability.md). Reopen via child's queue observer. Display input/status until taken. Preserve chunk offsets and automatically render full replies in place.

Keep IME and Shift+Enter local. In existing conversations Enter/Send steers, Ctrl+Enter or ⌘+Enter queues. Preserve mode on retry.

Quote pairs one settled selection with editable comment in a removable chip. Keep text/files. Number refs and comments at Send. New opens unsent selection card. Capture authorized visible text only (terminal current screen), excluding replacement editors. Capture Activity on explicit selection-free New/open including close reversal only. Navigation/existing threads add nothing. Automatic refs cannot enable empty Send.

Side Ask freezes selection and full published UTF-8 SHA-256 across adjacent loaded parts of one message/resource. Read full source by identity/revision on action only. First Send captures committed parent history. Keep admitted question until published. Reauthorize from parent header after close releases observer. Fill narrow region. Freeze ordered child quotes/comments locally with Send key. No nested side panels. [Membership](../ai/flower-thread-fork-coordination.md#parent-scoped-membership) · [Read confirmation](flower-read-state.md)

## Global Ask Redi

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

Freeze target, anchor and selection. Name destinations. Transcript New references current thread, Side opens child draft, list New references row. Elsewhere share Ask. Layer portals over cards. Retain menus on scroll. Check native owner. Host chrome covers remote pixels/foreign frames.

# Boundaries

Refs/search/labels cannot change cwd/routing/permissions/upload owner. Floret owns history; companion/outbox own placement/admission recovery.

# Evidence

check-ask-flower-previews.mjs uses a scripted provider. check-ask-flower-resources.mjs compares real model/preview/canonical/provider for same-name resources with in-memory credentials. Composer/context/native/browser and flower_file_context_integration tests cover scope/restart. Automation final-adapter tests cover embedded refs.
