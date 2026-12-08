---
type: UI Contract
title: Flower composer attachments
tags: [ui, flower, attachments, composer, accessibility]
lifecycle: contract
reviewed_at: "2026-12-08"
---
# Summary

One Flower controller owns attachment select/paste/drop/retry/remove/preview/send. The chat toolbar always retains its leftmost Plus attachment button. Thread-detail loads, model-capability refreshes and temporary editing restrictions disable it without removing its DOM node or shifting the toolbar.

# Contract

Enable attachment selection when editable transport and capability are ready; otherwise keep the same disabled Plus. Scope drafts/staging per conversation. Convert text above 50,000 Unicode code points only after successful staging. Retain selected local bytes while loading. Invalid Unicode, drift, quota or pre-capture failure preserves input. Once captured, outbox owns exact recovery; never overwrite newer edits, invent an attachment-only prompt or send on restore.

All file types may be staged regardless of model or preview support. Enforce upload limits/transport readiness; model changes do not restage. Do not poll models or reject staged files by modality. Present canonical opaque bytes in both carriers; provide native content when supported, otherwise an honest manifest.

## Connection-local editing

Visible text, a selected attachment or an explicit reference admits an ordinary message. Whitespace, controls and default-ignorable characters alone keep the draft editable. Validation preserves authored text and runs before long-text conversion.

Ordinary New resumes the last edited unsent draft. Directory New resumes a matching draft. Changing the editor directory retargets the same draft without moving attachments. New chat is a single button. A separate Unsent drafts action appears only when ordinary drafts exist. It restores a selected draft or asks for confirmation before discarding the current draft. Draft identity, upload authority, submission identity and navigation selection are independent. Queued and canonical user messages preserve authored line breaks.

One Shell coordinator spans Activity/Workbench; Desktop scopes by connection. A surface binds its transport to the conversation controller. Detach leaves other writable bindings intact; losing the last pauses uploads with bytes retained until writable again unless Runtime suspended. Distinguish preparation, capacity wait, pause, transfer and failure; diagnostics omit names/content/credentials. Click, Enter and queue require complete ready set; failure consumes nothing. Only explicit submission sends text and all selected IDs. Unknown admission keeps request identity.

## Queued content
Execution leaves select/paste/drop/reference controls usable. Users may add/remove/send resources; staged copies survive queue removal and canonical bytes remain immutable.

## Canonical Presentation
Previews use authenticated `loadMessageAttachment`: Env App prepares local credentials; Desktop uses scoped Runtime IPC GET with bounded canonical-MIME bytes. Chromium coverage includes 320 CSS pixels without horizontal overflow.

# Boundaries

The shared Flower UI owns attachment presentation, connection-local interaction state, and ordered controller behavior. Floret alone owns canonical turn membership and admitted attachment history.

Canonical timeline projection does not fall back to a staged client snapshot when Floret membership is unavailable.

# Evidence

- `redeven:internal/flower_ui/src/attachments/flowerAttachmentModel.ts` - Source.
- `redeven:internal/envapp/ui_src/src/ui/FlowerSurface.composerStability.browser.test.tsx` - Delayed thread/model navigation, persistent button identity, upload and draft isolation across desktop, mobile and companion layouts.
