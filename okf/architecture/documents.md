---
type: Product Architecture
title: Docs editing, sharing and Redi suggestions
tags: [documents, activity, permissions, storage, redi]
lifecycle: contract
reviewed_at: "2026-12-20"
---
# Summary

Desktop and web share one Docs library for text, [Sheets](sheets.md) and dashboards. Keep the Dashboard shortcut in More and honor saved layouts. Environment Runtime owns content, grants and versions. Clients keep drafts in memory and check revisions. No project, directory or model required.

# Contract

## Access and storage

Migrate and verify `apps/documents/documents.sqlite` before readiness. Include in Environment backups. `/_redeven_proxy/api/docs` requires live HTTP session, `X-Redeven-Docs-Scope` matching the UI cache, Environment rights and [membership](document-collaboration.md#access). Never cache responses. Scope the last opened ID per login.

## Personal library

Private by default. GET `/library` returns visible items, folders, roles and unread count. Check folder names on rename or removal. Removal only unfiles. POST `/:id/organize` privately sets folder, favorite, pin or visit. Sort by visit in Recent, otherwise pin then change time. Use distinct file icons even when shared or pinned. Combine location and file type before paginating search. Create in the selected personal or team folder. Import workbooks privately. Label overflow tools. Show save status beside the title.

## Editing and synchronization

UUID, 240-character title, 512 KiB Markdown. Milkdown preserves untouched CommonMark/GFM blocks. Allow source editing, export and inline PNG/JPEG/WebP without fetching author URLs. Navigate headings by occurrence. Slash on blank lines opens local commands outside autosave. Escape cancels, double slash escapes.

PUT checks base revision (zero creates), deduplicates latest retries and atomically appends immutable edits, restores or archive changes. Page 50 backwards exclusively. Archives are read-only. Serialize [saves](document-collaboration.md#editing), defer IME, preserve newer typing and failed drafts, block unsafe switches and warn before unload. Refresh on entry, reconnect or invalidation.

## Dashboards

Schema v8 stores `dashboard_versions` with empty Markdown. Creation (including in team spaces), PUT and restore require readable books, tabs, ranges and ordered headers. No implicit access to sources. Readers see design and field names. Reauthorize all sources including Docs embeds (`#docs/<id>/dashboard`). Drop results on access loss.

Left join up to three more tabs across books from any preceding field to unique nonblank keys. Flag misses. Intersect local search, four slicers, picks and drill paths, retaining alternatives on the initiating chart. Page 20 source rows. Limit charts to 200 groups, 12 metrics and 16 nonoverlapping cards on 12 columns. Derive metrics from prior aggregates. Default to latest ISO month. Compare inclusive ranges a year and month earlier, preserving whole months. Omit rates for missing or zero denominators.

POST `/:id/dashboard` requires full permission. Send headers and request, adding saved design and six private revision-bound turns for refinement. Recheck grants and revisions, validate references and preview before explicit publication.

## Redi

Flush and bind revision and occurrence. Restore selections only when editor, revision, offsets and text match. GET `/:id/writing` pages 20 pairs per actor, item and thread. With full and edit rights, POST `/:id/suggest` sends 64 KiB selection or body, 4 KiB request and six untrusted exchanges (96 KiB) without tools for up to 90 seconds. Recheck access, revision and count before private append. Confirm deletion against count. Cancellation restores prompts.

## Selective review

Align unchanged paragraphs, preserve separators and fences, group connected changes. Limit 1,024 blocks per side. Collapse over 256 parts. Review title separately. Apply checked parts to frozen targets. Recompute proposals on save. `selected_changes` must increase and identify changed parts. Omission selects all. Copy preserves proposals. Stale proposals allow full copies only.

## Conversation tools and review

Require interactive Environment root, bound thread, live principal and Redi permission. Exclude temporary, plugin, project, automation, shared workspace, detached and remote runs. Respect Workspace and Auto Approval limits. Read-only permits `docs_find` (12 [hits](document-knowledge.md)) and `docs_read` (4,000 code points per fixed-revision page). Treat content as untrusted. Omit bodies from Activity.

Require initiator approval or Full Access for private `docs_create` (owner and request ID) and `docs_propose` (title, body or unique replacement). Persist effects and chat origin. Allow one proposal per actor and document. Refinements and links require its ID. GET or DELETE `/:id/proposal/:proposalID` reads or dismisses. Only authenticated user PUT with matching grant, head and proposal publishes and consumes atomically. Notify privately until then. Clear on archive or edit loss.

# Boundaries

[Teams](document-teams.md) owns inheritance. Desktop verifies Environment and Runtime start before navigation.

# Evidence

[Store](../../internal/documents/store_test.go), [tools](../../internal/ai/document_tools_test.go), [browser](../../internal/envapp/ui_src/scripts/checkDocs.mjs), [Desktop](../../desktop/scripts/check-docs.mjs).
