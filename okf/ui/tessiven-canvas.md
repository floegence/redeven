---
type: UI Contract
title: Tessiven canvas navigation, relationships and Redi reading
tags: [ui, tessiven, graph]
lifecycle: contract
reviewed_at: "2026-11-17"
---
# Summary

Floe owns graph mechanics; Tessiven owns topology, navigation, lifecycle and scoped Redi context. Reads preserve revision/authority; failures remain visible without route substitution. Logical boundaries and declared responsibilities distinguish structure from entities.

# Contract

## Canvas surfaces

[Scoped operations](../ai/tessiven-runtime-operations.md) owns authority. Retain visited views, keyed rows, pins, filters and focus. Disable inactive focus and disconnected/read-only writes. Use responsibility icons, reversible archive, explicit tag save/cancel and confirmed Delete. Review removed versions/chats and retained services/refs. Freeze version/target. Await busy settlement or stale review. Resume partial cleanup and release Redi cache only on [deletion](../architecture/tessiven-canvas-contract.md#permanent-deletion) success.

Keep new canvas local until Send/Goal. Examples only fill/focus. Never add hidden prompts, require directory or claim resources. Stage normalized unique absolute references without changing cwd/text or sending. Fence scope changes. Preserve drafts and empty canvases. No precreation history/export. Freeze create ID/payload. Bind actual canvas/context to frozen turn/settings before admission. Separate create retry from send outbox. Fence late navigation.

## Navigation and rendering

Honor authored ranks, positions and isolated nodes in canvas/thumbnail. Authenticate lists, events and deep links. Never queue offline writes, replay navigation or persist browsing geometry. Draw one directed overview connector per endpoint pair. Focus shows internal relations without group self-loops.

Single toggle preserves camera and moves only collisions. Collapse all uses expanded top/center, removing empty bands without axis change. Expand all restores canonical layout. Share collapsed/reopen/thumbnail reference. Honor explicit layers and directionless coordinates. Refit only on bulk actions. Navigation cancels framing. Reveal relative to group. Animate from painted geometry preserving focus/reduced motion.

Distinguish dashed groups, neutral entities and service kinds. Collapsed groups preview four services and link relationships. Floe owns pins, reciprocal/collinear routes and elbows. Preserve directed relations across crossings without junctions. Use 24px corner inset/clearance, 64px spacing and 32px padding.

## Document reading

Lazy-load exact saved YAML read-only with theme, lines, guides, fold, find and default-on wrapping. Escape closes Find first. Name by canvas/version. Copy/export original bytes. Keep plain source readable during load. Report clipboard errors. Never write revisions.

## Relationship summaries

Group canonical endpoints, granularity, kind, exact protocol and locality identically across canvas/thumbnail. Replace inline tables on collapsed cards with counted entry opening patterns, records, filters, pagination and scoped Redi references. Retain local route previews. Avoid raw-count header expansion, popups and reference truncation.

## Redi replies

Share transcript, composer and authorized actions across chats with one active root. Desktop uses query-free `flower-threads` GET. Activate history before composer, drafts after admission. Busy root/child blocks switch/new. Preserve selection on 409 without cancellation. Gate on live canvas metadata, never ordinary IDs/receipts. Keep submitted owner on provisional receipt. Refresh late receipts without replay. Preserve drafts/copy/export/fork.

# Boundaries

iOS shares TessivenGraph/Floe, validating canvas/version/object messages. Ask focuses only. No fallback route. Share groupLayouts, callbacks and styles without extra engine/menu/router. Preserve topology and inspectable model through navigation/culling. Index aggregation.

### Product verification

Verify connected send, stream and menus on both hosts. Model/E2E checks cover provider create/edit/history/reload/narrow/dark/restart/context receipts. Separately verify native processes against real services, authority and uncertainty. Remove credentials and preserve source profiles.

# Evidence

Overview/group-motion suites verify authored vertical graphs, four directions, reopening, camera ownership and animation. Kubernetes tests require zero collinear overlap across expanded/collapsed/mixed overviews, visible hosts and post-toggle paint. Graph-polish, arrow-clearance and lifecycle check hierarchy, routing and identity. Desktop IPC tests native open/close/invalid paths.
