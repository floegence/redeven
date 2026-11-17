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

[Scoped operations](../ai/tessiven-runtime-operations.md) owns environments. Responsibilities use distinct icons. Cards/rows/details expose More, keyboard/pointer open, pins/tags, archive/restore and confirmed Delete. Published controls/view preference and lazy KeepAlive retain visited views,inactive unfocusable,preview suspension local,keyed rows,readonly/disconnect no mutation. Pins separate top section with direct unpin/focus retention. Tags suggestions/add/remove/Save/error,Cancel discards;filters survive mode,archive reversible.

Delete identifies removed versions/chats and retained services/references. Cancel/Escape no effect,submit freezes version/target/disables dismissal. Busy/stale requires settlement/review;partial cleanup retry survives restart. Success releases Flower cache/library;external deletion invalidates. [Storage lifecycle](../architecture/tessiven-canvas-contract.md#permanent-deletion) owns effects.

New canvas is local draft until explicit Send/Goal;examples/references/empty input create nothing. Reopen retains lifetime draft,precreation has no history/export/lifecycle,existing empty canvases preserved. Idempotent create freezes request/payload,assigns real canvas/context to frozen turn/settings before canonical admission,no provisional API ID. Local scope retains input;create retries vs canonical outbox stay distinct,late receipt never navigates another session. Examples fill/focus only,localized Tessiven/components/relations/validation/evidence boundaries,no hidden prompt expansion. Illustration claims no resources/required project directory;connected examples use authorized discovery/uncertainty. Examples wrap above measured composer,hide at submission until saved graph,never return for existing chat. Directory picker adds normalized deduped removable absolute ref without cwd/text/send;scope/interaction changes close rather than retarget.

## Navigation and rendering

Canvas/thumbnail share layout/visibility; positions order within rank and fit includes isolated nodes. Listing/events/deeplinks await auth;reconnect neither replays navigation nor clears selection/queues mutation. Root overview has one directed connector/endpoint pair;host focus retains internal relations,no group self-loop. Browsing never writes document geometry. Individual group toggles keep the viewport and supply visible positions to Floe preferred placement, retaining the spatial map and moving only collisions. Collapse all places summaries at their canonical expanded container's top and horizontal center, then uses Floe compressed placement to remove empty bands without rotating or reversing either axis. Expand all restores that canonical layout. Initially collapsed canvases, reopened overviews and previews use the same reference; authored coordinates without a direction field retain their spatial map. Explicit layers remain authoritative. Only bulk commands automatically refit after initialization; individual toggles retain the camera. Bulk layout and camera changes animate together through published Floe primitives. Direct navigation interrupts camera motion and supersedes pending automatic framing; fitted views reserve space for floating controls. Newly revealed members follow their group; hidden authored coordinates never pull them away. Floe animates bounds/routes together, retains focus/selection, reverses from painted geometry and honors reduced motion. Cards read reactively. Logical groups use dashed, shadow-free boundaries; entities use solid neutral cards without color strips. Authored layers supply numbers/tones; declared service kinds supply responsibility text and service icons, never inferred host types. Headers avoid duplicate service glyphs. Collapsed groups show at most four compact service rows, full-inventory disclosure and the existing relationship browser entry; names wrap to two lines. Empty resource endpoints reserve no footer. Canvas/preview share corner inset 24, obstacle clearance 24, spacing 64 and side padding 32. Published Floe owns exclusive automatic border pins and separation of collinear routes across compound scopes, including reciprocal arrows. It preserves geometry and arrow approaches; narrow corridors may require an extra elbow. Perpendicular crossings are not junctions. Tessiven does not rewrite paths or merge distinct directed relationships.

## Document reading

View exact saved YAML lazily in themed read-only viewer with lines/guides/fold/find/default wrap/toggle. Find Escape precedes dialog. Filename binds canvas/version;copy/export original bytes,plain source readable while loading,clipboard errors visible,no revision writes.

## Relationship summaries

Aggregate canonical endpoints/granularity/kind/exact protocol/locality consistently in canvas/thumbnail. Collapsed cards do not inline relationship tables. The counted relationship entry opens all patterns, exact records, filters, pagination and scoped Flower references. Host inventories retain local route previews. No raw-count header expansion, hover/focus popups or reference truncation.

## Flower replies

One themed title/transcript/composer,end padding preserves choices/actions outside fade. Many chats/one active root;More new/history(active)/settings/children/available Computer/files. Desktop exact query-free flower-threads GET. Activate history before composer,new draft activates only on admission. Preserve drafts/copy/export/fork. Busy root/child blocks switching/new;409 retains selection/error without cancellation. Live metadata owns activation,late receipt refreshes not reposts. Never expose canvas chat through stale ordinary IDs/live receipts;existing content waits metadata,provisional receipt retains submitted owner. Canonical messages/tools/input/approval/errors,existing canvas opens combined window.

# Boundaries

iOS shares TessivenGraph/Floe and validates canvas/version/object messages. Ask focuses without sending;failure no fallback route. Shared groupLayouts mapper,no extra engine/menu/router. Navigation preserves topology; culling retains the inspectable model; indexes bound aggregation. Native hosts share callbacks/styles.

### Product verification

Dev rendering is not connected Env proof. Both hosts require send/stream/menu checks; model/E2E qualification covers provider create/edit/history/reload/narrow/dark/restart/context receipts. Native process management requires separate real-service/authority/unknown checks. Remove credentials,keep source profiles unchanged.

# Evidence

Overview and group-motion browser suites verify coordinate-authored vertical graphs, all four explicit directions, reopening, manual camera ownership and smooth motion. Kubernetes route-lane browser acceptance checks zero collinear overlap in expanded, collapsed and mixed overviews, every visible host focus, and painted paths after bulk toggles. Graph-polish, arrow-clearance and lifecycle suites verify hierarchy, routing and identity; Desktop IPC verifies native open/close/invalid paths.
