---
type: UI Contract
title: Redi composer attachments
tags: [ui, flower, attachments, composer, accessibility]
lifecycle: contract
reviewed_at: "2026-12-08"
---
# Summary

One Redi controller owns attachment selection, paste, drop, retry, removal, preview and send. Keep the leftmost Plus mounted and toolbar stable through thread loads, model refreshes and editing restrictions. Enable it only with editable transport and ready capability.

# Contract

Scope staging/drafts per conversation. Convert >50,000 Unicode code points only after staging. Retain bytes during load and input on invalid Unicode, drift, quota or pre-capture failure. Recover captured state via outbox. Never overwrite edits, invent prompts or send on restore.

Stage any type within limits regardless of preview/model. No polling or restaging on switch. Both carriers use native content when supported, else manifest, preserving opaque bytes.

## Connection-local editing

Require visible text, attachment or explicit reference. Validate unchanged input before conversion. Whitespace, controls and default-ignorables stay editable.

New chat resumes last edited unsent draft, matching directory for sidebar actions. Keep actions stable. Retarget directories without moving files. Separate draft/upload/submission/navigation identities. Keep queued and admitted line breaks.

One Shell coordinator spans Activity/Workbench. Desktop scopes by connection. Bind per conversation, detach independently. Losing last writable binding pauses uploads, retaining bytes unless Runtime suspends. Distinguish preparation, capacity wait, pause, transfer and failure. Exclude names/content/credentials from diagnostics. Click, Enter or queue explicitly submits text and all IDs only when ready. Failures consume nothing. Keep unknown request identity.

## Queued content
During runs allow select/paste/drop/reference, resource changes and send. Queue removal retains staged copies. Canonical bytes remain immutable.

## Canonical Presentation
Use authenticated `loadMessageAttachment` with Env local credentials or scoped Desktop Runtime IPC GET for bounded canonical-MIME bytes. Chromium covers 320 CSS px without horizontal overflow.

# Boundaries

Redi owns presentation and local ordering. Only Floret establishes turn membership/history. Never substitute staged snapshots.

# Evidence

- `redeven:internal/flower_ui/src/attachments/flowerAttachmentModel.ts`
- `redeven:internal/envapp/ui_src/src/ui/FlowerSurface.composerStability.browser.test.tsx` - Delayed navigation, Plus and draft/upload isolation.
