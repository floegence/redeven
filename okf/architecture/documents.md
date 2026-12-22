---
type: Product Architecture
title: Docs editing, sharing and Redi suggestions
tags: [documents, activity, permissions, storage, redi]
lifecycle: contract
reviewed_at: "2026-12-22"
---
# Summary

Desktop and web share text, [Sheets](sheets.md) and dashboards without project, directory or model. Use one Docs library and Activity destination. Environment Runtime owns content, grants and versions. Clients keep drafts in memory. Scope the last opened ID per login.

# Contract

## Access and storage

Migrate and verify `apps/documents/documents.sqlite` before readiness. Include in Environment backups. `/_redeven_proxy/api/docs` requires live HTTP session, `X-Redeven-Docs-Scope` matching UI cache, Environment rights and [membership](document-collaboration.md#access). Never cache responses.

## Personal library

Default private. GET `/library` lists visible items, folders, roles and unread count. Check names on rename/removal. Removal only unfiles. POST `/:id/organize` privately sets folder, favorite, pin or visit. All shows one tree. Expand folders in place. File once under a personal folder, otherwise the visible team folder, space or root. Sort Recent by visit, siblings by pin then change. Keep distinct file icons. Search, type and special views span folders. Filter before paging. Create in the indicated location, import books privately. Anchor routine library actions locally. Reserve dialogs for complex settings and review. Show save state beside title.

## Editing and synchronization

UUID, 240-character title, 512 KiB Markdown. While editing untitled text, follow the first nonempty top-level heading across autosaves. Manual naming or reopening a saved name ends tracking. Clearing the name re-enables it on the next edit. Never rename on read. Milkdown keeps untouched CommonMark/GFM blocks. Allow source editing, export and inline PNG/JPEG/WebP. Never fetch author URLs. Navigate headings by occurrence. Blank-line slash opens local commands outside autosave. Escape cancels, double slash escapes.

CommonMark and GFM are the interchange contract. Parse typed fences on Enter, retain code info strings, and lift empty items one level. Alt+F10 focuses selection formatting, copy, comment and Redi actions. Table controls share the format strip and context menu. Preserve the header, one body row and column alignment. Position image drops and their guide from the same boundary. Keep transient controls out of Markdown. File reads leave editing live. Superseding choices and continued editing cancel pending navigation.

Hover, tap or press Alt+F9 for the enclosing top-level block. Keep controls outside Milkdown. Right-click or Shift+F10 shows available passage, link, clipboard, formatting and history commands. Focus the menu for pointer entry and the first command for keyboard entry. Escape returns to the editor. Discard stale targets on document changes. Run edits through undo history. Keep comment drafts bound to their quote or thread across tab switches. Side panels retain reading width through reversible transitions. Inert hidden panes release focus. Respect reduced motion.

PUT verifies revision (0 creates), deduplicates latest retries and appends immutable edits/restores/archive changes atomically. Page 50 backwards exclusively. Archives read-only. Serialize [saves](document-collaboration.md#editing), defer IME, keep later edits and failed drafts, guard switches and unload. Refresh on entry/reconnect/invalidation.

## Dashboards

Route old Dashboard links, Desktop and Redi targets through the same authenticated Docs open and draft flush. A targetless dashboard request selects the library type filter. See [Activity restoration](../ui/activity-navigation-restoration.md#local-record-and-migration).

Schema v8 stores `dashboard_versions` with empty Markdown. Creation including teams, PUT and restore require readable books, tabs, ranges and ordered headers. Readers see design and field names without source grants. Reauthorize sources even in Docs embeds (`#docs/<id>/dashboard`). Drop results on access loss.

Left join ≤3 more tabs across books from any preceding field to unique nonblank keys. Flag misses. Intersect local search, four slicers, picks and drill paths, keeping alternatives on initiating chart. Page 20 rows. Allow 200 groups, 12 metrics and 16 nonoverlapping cards on 12 columns. Derive metrics from prior aggregates. Default latest ISO month. Compare inclusive ranges a year and month earlier, keeping whole months. Omit rates with absent/zero denominator.

POST `/:id/dashboard` requires full permission. Send headers and request plus saved design and six private revision-bound turns for refinement. Recheck grants/revisions, validate refs and preview before explicit publication.

## Redi

Reuse Redi’s icon, composer input and web-only Markdown answers without automatic media or HTML previews. Closing the pane preserves the current prompt. Attach selected text inside the composer. Removing it starts a fresh whole-document context with the same prompt. A fresh whole-document prompt follows saves. Bind selections and existing exchanges to the saved revision and occurrence. Restore selection on matching editor, revision, offsets and text. GET `/:id/writing` pages 20 pairs per actor/item/thread. Full and edit rights permit POST `/:id/suggest` with 64 KiB selection/body, 4 KiB request and six untrusted exchanges (96 KiB), tool-free up to 90 seconds. Text threads can specify `auto`. Redi returns exactly `["answer", Markdown]` or `["edit", replacement]`. Reject malformed pairs before appending and only offer edits for explicit review. Recheck access, revision and count before private append. Confirm deletion against count. Cancel restores prompts.

## Selective review

Align unchanged paragraphs, keep separators/fences, group connected edits. Cap 1,024 blocks/side. Collapse over 256 parts. Review title separately. Apply checked parts to frozen targets. Recompute on save. `selected_changes` must increase over changed parts. Omit for all. Copy keeps proposals. Stale allows full copies only.

## Conversation tools and review

Require interactive Environment root, bound thread, live principal and Redi permission. Exclude temporary, plugin, project, automation, shared, detached and remote runs. Honor Workspace/Auto Approval. Read-only permits `docs_find` (12 [hits](document-knowledge.md)) and `docs_read` (4,000 code points/fixed-revision page). Distrust content. Omit bodies from Activity.

Private `docs_create` (owner/request ID) and `docs_propose` (title, body or unique replacement) need initiator approval or Full Access. Store effects/chat origin. One proposal per actor/document. Refinements/links need ID. GET or DELETE `/:id/proposal/:proposalID` reads or dismisses. Authenticated user PUT matching grant/head/proposal alone publishes and consumes atomically. Notify privately until then. Clear on archive/edit loss.

# Boundaries

[Teams](document-teams.md) owns inheritance. Desktop checks Environment and Runtime start before navigation.

# Evidence

[Store](../../internal/documents/store_test.go), [tools](../../internal/ai/document_tools_test.go), [browser](../../internal/envapp/ui_src/scripts/checkDocs.mjs), [Desktop](../../desktop/scripts/check-docs.mjs).
