---
type: UI Contract
title: Flower composer attachments
tags: [ui, flower, attachments, composer, accessibility]
lifecycle: contract
reviewed_at: "2026-12-08"
---
# Summary

One Flower controller owns attachment selection, paste, drop, retry, removal, preview and send. Keep the leftmost Plus mounted and toolbar stable through thread loads, model refreshes and editing restrictions. Enable it only with editable transport and ready capability.

# Contract

Scope staging and drafts per conversation. Convert text above 50,000 Unicode code points after successful staging. Keep selected bytes while loading and preserve input on invalid Unicode, drift, quota or pre-capture failure. After capture recover exactly via outbox. Never overwrite newer edits, invent prompts or send on restore.

Stage any type within transport and upload limits regardless of preview or model. Never poll models or restage on switch. Both carriers represent canonical opaque bytes via native content when supported, otherwise manifest.

## Connection-local editing

Require visible text, attachment or explicit reference. Validate before conversion without changing text. Whitespace, controls or default-ignorables alone stay editable.

New chat resumes the last edited unsent draft, matching directory for sidebar directory actions. Keep sidebar actions stable. Directory edits retarget in place without moving files. Separate draft, upload, submission and navigation identities. Preserve queued and admitted line breaks.

One Shell coordinator spans Activity/Workbench, Desktop scopes by connection. Bind surface transports per conversation. Detach independently. Losing the last writable binding pauses uploads, retaining bytes until writable unless Runtime suspends. Distinguish preparation, capacity wait, pause, transfer and failure. Exclude names/content/credentials from diagnostics. Click, Enter and queue send text and all selected IDs only on explicit submission with complete ready set. Failure consumes nothing. Keep unknown request identity.

## Queued content
During execution retain select/paste/drop/reference and resource addition, removal and send. Queue removal preserves staged copies. Canonical bytes stay immutable.

## Canonical Presentation
Previews use authenticated `loadMessageAttachment`: Env App prepares local credentials; Desktop uses scoped Runtime IPC GET with bounded canonical-MIME bytes. Chromium coverage includes 320 CSS pixels without horizontal overflow.

# Boundaries

Shared Flower UI owns presentation and ordered connection-local interaction. Only Floret establishes turn membership and attachment history. Never substitute staged snapshots.

# Evidence

- `redeven:internal/flower_ui/src/attachments/flowerAttachmentModel.ts`
- `redeven:internal/envapp/ui_src/src/ui/FlowerSurface.composerStability.browser.test.tsx` - Delayed navigation, stable Plus and upload/draft isolation across layouts.
