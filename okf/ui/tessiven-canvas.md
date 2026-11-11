---
type: UI Contract
title: Tessiven canvas navigation, relationships and Flower reading
tags: [ui, tessiven, graph]
lifecycle: contract
reviewed_at: "2026-11-11"
---
# Summary

Published Floe owns graph layout/routing/paint; Tessiven supplies canonical topology and details. Browser popup and native opening failures remain visible; never silently choose another route. Read-only document inspection preserves exact saved bytes and never changes canvas versions or navigation authority. Product adapters preserve node identity and current selection while the published renderer owns geometry and interaction mechanics.

# Contract

## Canvas surfaces
Connected environments and Runtime details follow [scoped operations](../ai/tessiven-runtime-operations.md#runtime-operations). Distinct infrastructure responsibilities have distinct icons; repeated instances retain the same icon.

### Empty canvas prompts
An empty canvas without a started conversation presents one heading and compact example labels without explanatory paragraphs or per-example icons. Each label inserts its complete localized prompt into the same focused Flower composer; it neither navigates nor submits. The expanded prompt visibly specifies generating, validating and saving to the current Tessiven canvas, the scenario's components and relationships, and its evidence and operation boundaries. Users can review and edit all instructions before Send; no hidden expansion happens at submission. Architecture examples use illustrative nodes/instances and require no repository or live environment. Connected-service prompts use authorized read-only discovery, identify unconfirmed relationships and request missing context instead of inventing a topology. No starter assumes the conversation directory contains a project. Examples wrap and scroll within the space above the measured initial composer. The same initial-composer state owns the welcome content: explicit submission removes both immediately, leaving an empty graph behind the generating conversation. Existing conversations never redisplay starters while awaiting their first saved graph.

The composer exposes Reference directory in both fresh and existing canvas conversations. Flower owns its published directory picker, canonical draft references and submission. An explicitly confirmed absolute directory becomes a removable reference; selection preserves draft text and working directory, deduplicates by normalized path, and never sends. Cancel and failed navigation add nothing. Canvas/session, filesystem scope and interaction changes close a stale picker rather than attaching to a replacement target.

## Navigation and rendering
### Layout and routing
Canvas and thumbnails share Floe direction/layers/visibility. Saved positions order within rank, never override it. Isolated positioned nodes contribute actual bounds for fit.

Initial library, event subscription and deep-link reads wait for the existing Environment authenticated resource-access owner to become ready; a bound HTTP lifecycle alone is not connected authority. No second connection or queued mutation is introduced. Reconnecting does not replay a consumed canvas/version request or reset a user's later selection.

### Connection scopes
Default overview has one directed connector per root endpoint pair; internal relationships remain in canonical overview without group self-loops. Overview/thumbnails always paint root scope, even during focused-host detail.

### Controls and rendering
Expand/collapse all groups reflows once, preserving selected visible object or enclosing group, without a document version. Large-graph tests count actual hosts, including grouped hosts.

## Document reading
View document lazily opens exact saved YAML in Floe's read-only themed code viewer: line numbers, guides, folding/find, default wrap and explicit wrap toggle. Escape closes find before dialog. Filename identifies canvas/version; copy/export preserve bytes, not reserialization. Plain source remains readable during loading; clipboard errors remain visible. Reading never changes versions.

## Relationship summaries
### Group summaries
Patterns use ordered canonical endpoints/granularity, kind, exact protocol and locality. Canvas/thumbnail share projection; raw relationship count never expands every group header.

### Interaction and details
Hover/focus never opens popups; lists never silently truncate at 100 references.

## Flower replies
### Reading surface
One opaque themed reading surface spans title/transcript/composer, with restrained border/shadow and compact spacing. End padding keeps final choices readable; actions stay outside fade.

### Actions and continuity
Each canvas owns multiple conversations with exactly one active. More offers new/history with active indicator, settings, subagents, available Computer actions and files. Desktop permits the exact canvas flower-threads GET route without queries through its existing Runtime adapter. Activate history before opening composer. New drafts replace active identity only at canonical admission; returning preserves drafts. Copy/export/explicit fork remain shared across Desktop/Env.

Ongoing root/child work disables switching/new; server rejects stale activation, preserving visible errors/selection. Stop or settle first; switching never cancels implicitly. Live canvas metadata owns selection. Late admission refreshes it rather than posting another selection; canvas/visibility changes preserve drafts. Ordinary navigation, including stale ThreadID/live receipts, never renders canvas conversations. Existing content waits for product metadata; provisional new-thread receipts retain submitted canvas ownership. All messages/tools/questions/approvals/errors stay canonical; existing canvases open the combined window directly.

# Boundaries

The iOS host bundles shared TessivenGraph and published Floe as fixed resources. Data-only loading/rendered/failure/immutable selection messages are validated against canvas/version/objects before native details/Flower. Ask Flower focuses without sending.

### Explicit Group Packing
The shared mapper passes only visible presentation.groupLayouts to Floe; no second layout engine/menu. Browsing changes scenes, not saved topology/versions. Worker faults never produce guessed routes; culling cannot alter inspectable models. Native hosts share summary browsing/exact-object callbacks and load foundation plus graph styles. Canonical indexes/Set deduplication bound aggregation without another graph/router.

### Product verification
A rendered component or dev-server HTTP 200 is not connected Env acceptance. Both hosts must send a turn, display canonical streaming and exercise the compact reply menu using owned browser/Runtime fixtures.

`scripts/check_tessiven_model.mjs` explicitly qualifies a fresh actual Runtime and real provider through the Local UI composer: create, exact second-turn edit, immutable history, deep-link reload, narrow/dark views, full process restart and same-thread continuation. `TestE2E_TessivenRealProviderCreateEditRestart` separately records canonical context use and tool receipts. Neither claims native Desktop process management; isolated real managed-service lifecycle and authority/unknown-effect tests cover their own boundary. Qualification credentials are temporary and source profiles remain byte-identical.

# Evidence

internal/envapp/ui_src/src/styles/tessiven-library.browser.test.tsx verifies short labels expanding into complete localized prompts, keyboard focus, explicit edited submission, immutable canvas context, and English/Simplified Chinese/Traditional Chinese layouts at desktop, narrow and short sizes. tessiven-directory-reference.browser.test.tsx covers picker confirmation/cancellation, reference removal/deduplication, unchanged working directory, submitted path context and canvas switching.

internal/envapp/ui_src/src/styles/tessiven-document.browser.test.tsx covers syntax/themes/wrap/read-only/find/copy/export. desktop/src/shared/desktopShellServiceCanvasWindowIPC.ts and desktop/src/main/main.ts own identity-only native request/ACK; native acceptance covers open/repeat/close/reopen and invalid rejection.
