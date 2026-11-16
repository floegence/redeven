---
type: UI Contract
title: Tessiven canvas navigation, relationships and Flower reading
tags: [ui, tessiven, graph]
lifecycle: contract
reviewed_at: "2026-11-16"
---
# Summary

Published Floe owns graph mechanics; Tessiven supplies topology,document navigation,lifecycle and Flower context. Saved-document reads change neither revision nor authority. Adapters preserve identity/selection and failures stay visible without route substitution. Canvas-owned conversations retain canonical execution and independent drafts.

# Contract

## Canvas surfaces

[Scoped operations](../ai/tessiven-runtime-operations.md) owns environments. Distinct responsibilities use distinct icons,repeated instances share. Cards/rows/details expose More,keyboard/pointer open,pins,tags,archive/restore,confirmed Delete. Published controls/view preference and lazy KeepAlive retain visited views,inactive unfocusable,preview suspension local,keyed rows,readonly/disconnect no mutation. Pins separate top section with direct unpin/focus retention. Tags suggestions/add/remove/Save/error,Cancel discards;filters survive mode,archive reversible.

Delete names permanent versions/conversations and retained services/references. Cancel/Escape no effect,submit freezes version/target/disables dismissal. Busy/stale requires settlement/review;partial cleanup retry survives restart. Success releases Flower cache/library;external deletion invalidates. [Storage lifecycle](../architecture/tessiven-canvas-contract.md#permanent-deletion) owns effects.

New canvas is local draft until explicit Send/Goal;examples/references/empty input create nothing. Reopen retains lifetime draft,precreation has no history/export/lifecycle,existing empty canvases preserved. Idempotent create freezes request/payload,assigns real canvas/context to frozen turn/settings before canonical admission,no provisional API ID. Local scope retains input;create retries vs canonical outbox stay distinct,late receipt never navigates another session. Examples fill/focus only,localized Tessiven/components/relations/validation/evidence boundaries,no hidden prompt expansion. Illustration claims no resources/required project directory;connected examples use authorized discovery/uncertainty. Examples wrap above measured composer,hide at submission until saved graph,never return for existing chat. Directory picker adds normalized deduped removable absolute ref without cwd/text/send;scope/interaction changes close rather than retarget.

## Navigation and rendering

Canvas/thumbnail share upstream layout/visibility;positions order within rank,isolated positioned nodes included in fit. Listing/events/deeplinks await auth;reconnect neither replays navigation nor clears selection/queues mutation. Root overview has one directed connector/endpoint pair;host focus retains internal relations,no group self-loop. Expand/collapse never saves. Floe animates bounds/routes together, retains focus/selection, reverses from painted geometry and honors reduced motion. Tessiven reads cards reactively and uses theme surfaces.

## Document reading

View exact saved YAML lazily in themed read-only viewer with lines/guides/fold/find/default wrap/toggle. Find Escape precedes dialog. Filename binds canvas/version;copy/export original bytes,plain source readable while loading,clipboard errors visible,no revision writes.

## Relationship summaries

Aggregate canonical endpoints/granularity/kind/exact protocol/locality consistently in canvas/thumbnail. No raw-count expansion of all headers,hover/focus popups or100-reference truncation.

## Flower replies

One themed title/transcript/composer,end padding preserves choices/actions outside fade. Many chats/one active root;More new/history(active)/settings/children/available Computer/files. Desktop exact query-free flower-threads GET. Activate history before composer,new draft activates only on admission. Preserve drafts/copy/export/fork. Busy root/child blocks switching/new;409 retains selection/error without cancellation. Live metadata owns activation,late receipt refreshes not reposts. Never expose canvas chat through stale ordinary IDs/live receipts;existing content waits metadata,provisional receipt retains submitted owner. Canonical messages/tools/input/approval/errors,existing canvas opens combined window.

# Boundaries

iOS shares TessivenGraph/Floe and validates canvas/version/object messages. Ask focuses without sending;failure no fallback route. Shared groupLayouts mapper,no extra engine/menu/router. Scene navigation never edits topology,culling never drops inspectable model,canonical indexes/Sets bound aggregation. Native hosts share exact callbacks/styles.

### Product verification

Dev-server rendering is not connected Env proof. Both hosts must send/stream/menus;check_tessiven_model.mjs and TestE2E_TessivenRealProviderCreateEditRestart cover actual provider create/edit/history/reload/narrow/dark/restart/context receipts. Native process management requires separate real-service/authority/unknown checks. Remove credentials,keep source profiles unchanged.

# Evidence

Tessiven graph-polish/organization/deferred/library/reference/document/lifecycle browser suites and Desktop service-canvas IPC cover exact identity/drafts/geometry/retries/native open-close-invalid paths.
