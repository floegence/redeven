---
type: UI Contract
title: Tessiven canvas navigation, relationships and Flower reading
tags: [ui, tessiven, graph]
lifecycle: contract
reviewed_at: "2026-11-17"
---
# Summary

Floe owns graph mechanics; Tessiven owns topology, navigation, lifecycle and scoped Flower context. Reads preserve revision/authority; failures remain visible without route substitution. Logical boundaries and declared responsibilities distinguish structure from entities.

# Contract

## Canvas surfaces

[Scoped operations](../ai/tessiven-runtime-operations.md) owns Environment authority. Retain visited views, keyed rows, pins, filters and focus. Inactive views are unfocusable; read-only/disconnected cannot mutate. Use declared responsibility icons, reversible archive, explicit tag save/cancel and confirmed Delete. Review removed versions/chats versus retained services/refs; freeze version/target on submit. Busy/stale requires settlement/review. Resume partial cleanup, release Flower cache only after success; see [deletion](../architecture/tessiven-canvas-contract.md#permanent-deletion).

New canvas stays local until explicit Send/Goal. Examples only fill/focus, with no hidden prompt, required directory or claimed resources. Directory picker stages a normalized, deduped absolute reference without changing cwd/text or sending. Fence scope changes. Preserve local draft and existing empty canvases; no precreation history/export. Freeze create ID/payload, bind actual canvas/context to frozen turn/settings before canonical admission. Create retry and send outbox are distinct; late receipt cannot navigate another session.

## Navigation and rendering

Canvas and thumbnail use authored ranks/positions and isolated nodes. Authenticate lists/events/deep links. Never queue offline mutations or replay navigation. Overview has one directed connector per endpoint pair; host focus shows internal relations, never group self-loop. Browsing writes no geometry.

Single toggle keeps camera and moves only collisions. Collapse all uses expanded container top/center, removing empty bands without rotating/reversing axes; expand all restores canonical layout. Initial collapsed/reopen/thumbnail share reference. Honor explicit layers and directionless coordinates. Only bulk actions refit; direct navigation cancels framing. Reveal relative to group. Animate from painted geometry, preserving focus/reduced motion.

Distinguish dashed groups, neutral entities and declared service kinds. Collapsed groups preview four services and link relationships. Floe owns distinct pins, reciprocal/collinear routes and elbows; crossings are not junctions. Keep 24px corner inset/clearance, 64px spacing and 32px padding. Never merge directed relations.

## Document reading

View exact saved YAML lazily in themed read-only viewer with lines/guides/fold/find/default wrap/toggle. Find Escape precedes dialog. Filename binds canvas/version;copy/export original bytes,plain source readable while loading,clipboard errors visible,no revision writes.

## Relationship summaries

Aggregate canonical endpoints/granularity/kind/exact protocol/locality consistently in canvas/thumbnail. Collapsed cards do not inline relationship tables. The counted relationship entry opens all patterns, exact records, filters, pagination and scoped Flower references. Host inventories retain local route previews. No raw-count header expansion, hover/focus popups or reference truncation.

## Flower replies

Many chats, one active root. Use canonical transcript/composer and available thread actions; Desktop uses query-free `flower-threads` GET. Activate selected history before showing composer, new draft only after admission. Busy root/child blocks switch/new; 409 preserves selection without cancellation. Live metadata controls activation. Late receipts refresh, never repost. Ordinary IDs/live receipts cannot expose canvas chat; wait for metadata and retain submitted owner on provisional receipt. Preserve drafts/copy/export/fork.

# Boundaries

iOS shares TessivenGraph/Floe and validates canvas/version/object messages. Ask focuses without sending;failure no fallback route. Shared groupLayouts mapper,no extra engine/menu/router. Navigation preserves topology; culling retains the inspectable model; indexes bound aggregation. Native hosts share callbacks/styles.

### Product verification

Dev rendering is not connected Env proof. Both hosts require send/stream/menu checks; model/E2E qualification covers provider create/edit/history/reload/narrow/dark/restart/context receipts. Native process management requires separate real-service/authority/unknown checks. Remove credentials,keep source profiles unchanged.

# Evidence

Overview and group-motion browser suites verify coordinate-authored vertical graphs, all four explicit directions, reopening, manual camera ownership and smooth motion. Kubernetes route-lane browser acceptance checks zero collinear overlap in expanded, collapsed and mixed overviews, every visible host focus, and painted paths after bulk toggles. Graph-polish, arrow-clearance and lifecycle suites verify hierarchy, routing and identity; Desktop IPC verifies native open/close/invalid paths.
