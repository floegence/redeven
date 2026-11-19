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

Canvas/thumbnail share layout with authored rank positions and isolated nodes. Auth gates lists/events/deeplinks; reconnect never replays navigation or queues mutations. Overview has one directed connector per endpoint pair; host focus retains internal relations, no group self-loop. Browsing never writes geometry.

Individual toggles keep camera and visible positions, moving only collisions via Floe preferred placement. Collapse all uses expanded container top/center and Floe removes empty bands without reversing/rotating axes. Expand all restores canonical layout. Initial collapsed, reopen and thumbnails use the same reference; coordinates without direction preserve their map and explicit layers stay authoritative. Only bulk actions refit after initialization, reserving floating controls. Direct navigation cancels pending framing/motion. Reveal members relative to group, not hidden coordinates. Floe animates bounds/routes/camera from painted geometry, retaining focus/selection and reduced motion.

Group boundaries dashed without shadow; neutral entity cards, no color strips/duplicate glyphs. Authored layers own number/tone; declared service kind owns icon/text. Collapsed groups show four compact service rows with two-line names, full disclosure and relationship entry. Empty endpoints have no footer. Shared corner inset 24, clearance 24, spacing 64, padding 32. Floe owns exclusive pins and separated collinear routes, including reciprocal edges and an extra elbow when needed. Crossings are not junctions; never rewrite routes or merge directed relations.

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
