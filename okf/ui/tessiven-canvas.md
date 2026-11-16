---
type: UI Contract
title: Tessiven canvas navigation, relationships and Flower reading
tags: [ui, tessiven, graph]
lifecycle: contract
reviewed_at: "2026-11-16"
---
# Summary

Published Floe owns graph layout, routing and interaction mechanics. Tessiven supplies topology, document navigation, lifecycle actions and Flower context. Adapters preserve identity and selection; failures stay visible without switching routes. Reading saved documents never changes revisions or resource authority.

# Contract

## Canvas surfaces
Connected environments follow [scoped operations](../ai/tessiven-runtime-operations.md#runtime-operations). Distinct infrastructure responsibilities have distinct icons; repeated instances share an icon.

### Canvas lifecycle actions
Cards/rows share More and pointer/keyboard open, pin/unpin, tags, archive/restore and confirmed Delete; details retain lifecycle menus. Floe owns controls/view preference. KeepAliveStack retains visited views lazily; inactive views cannot focus. Previews suspend locally, never the page. Rows reconcile by ID. Read-only/disconnected users cannot mutate. Pins occupy a separate top section, excluded below; their icon unpins directly and retains keyboard position. Tags offer suggestions, add/remove, Save/errors; Cancel discards. Filters survive view switches; archive is reversible.

Delete confirmation names the canvas, permanent version/conversation removal and preserved services/references. Cancel/Escape do nothing; submission fixes target/version and blocks dismissal. Busy/stale errors remain for settlement or latest-version review. Partial cleanup retains explicit retry across restart. Success releases cached Flower state and returns to the library; invalidation closes externally deleted canvases. [Storage lifecycle](../architecture/tessiven-canvas-contract.md#permanent-deletion) owns cleanup.

### Empty canvas prompts
New canvas opens a local composer draft, without creating a canvas, version or conversation. Returning/reopening retains that draft within the page lifetime; examples, references and empty sends never persist. No history/export/lifecycle actions appear before creation. Existing empty canvases are preserved.

First explicit Send (or Goal submission) resolves the draft through the existing idempotent create endpoint. A stable local scope retains text/references across real identity assignment; no provisional canvas ID crosses the API. Frozen turn input and provisional settings receive the real canvas/context before canonical admission. Create retries keep one request/payload; admitted-turn retries use the canonical outbox. Late completion updates its original session without navigating another view.

Compact examples fill/focus one composer without sending. Localized prompts name Tessiven, components, relationships, validation/save and evidence/operation boundaries. Send never expands prompts invisibly.

Illustrative architecture claims no real resources or required project directory. Connected-service examples use authorized read-only discovery and disclose uncertainty. Examples wrap above the measured composer. Submission hides them immediately, leaving the empty graph until saved content arrives; existing conversations never redisplay them.

Reference directory is available in fresh/existing conversations. Flower's published picker and draft-reference owner retain text and working directory. Confirmation adds a removable normalized/deduplicated absolute directory without sending; cancel/failure adds nothing. Canvas, filesystem scope or interaction changes close stale pickers instead of retargeting them.

## Navigation and rendering
Canvas/thumbnail share Floe layout/visibility. Saved positions order within rank; isolated positioned nodes count toward fit. Listing, events and deep links await authenticated Environment access. Reconnect never replays consumed navigation, resets selection or queues mutations.

Overview/thumbnails show root scope with one directed connector per endpoint pair; host focus retains internal relations without group self-loops. Expand/collapse reflows once, retains selection/enclosing group and never saves. Tests count grouped/ungrouped hosts.

## Document reading
View document lazily shows exact saved YAML in Floe's read-only themed code viewer with line numbers, guides, folding/find, default wrap and explicit wrap toggle. Escape closes find before dialog. Filename identifies canvas/version; copy/export preserve original bytes. Plain source stays readable during loading; clipboard failures stay visible. Inspection never changes versions.

## Relationship summaries
Canonical root endpoints, granularity, kind, exact protocol and locality determine aggregation. Canvas/thumbnail share projections; raw relation counts do not expand every group header. Hover/focus never opens popups and lists never silently truncate at 100 references.

## Flower replies
One themed surface spans title/transcript/composer. End padding keeps final choices readable; actions stay outside fading.

Each canvas owns multiple conversations and exactly one active root. More offers new/history (active indicator), settings, subagents, available Computer actions and files. Desktop permits exact query-free flower-threads GET through the existing Runtime adapter. Activate history before opening composer; new drafts replace active identity only at canonical admission. Returning retains drafts; copy/export/explicit fork remain shared across hosts.

Root/child work blocks switching/new; server rejects stale activation without cancelling work or losing selection/errors. Live canvas metadata owns activation. Late admission refreshes it instead of reposting selection. Visibility/navigation preserves drafts. Ordinary navigation never renders canvas conversations through stale ThreadID or live receipts. Existing content waits for product metadata; provisional create receipts retain submitted ownership. Messages, tools, questions, approvals and errors remain canonical; existing canvases open the combined window directly.

# Boundaries

iOS bundles shared TessivenGraph/published Floe. Validate loading/rendered/failure/immutable-selection messages against canvas/version/objects before details or Flower. Ask focuses without sending; opening failure never substitutes routes.

Authored groupLayouts use Floe's shared mapper, never a second engine/menu. Browsing changes scenes, not topology/versions. Worker faults cannot invent routes; culling cannot alter inspectable models. Native hosts share summary browsing, exact-object callbacks and foundation/graph styles. Canonical indexes/Sets bound aggregation without duplicate routers.

### Product verification
Rendered/dev-server fixtures do not certify connected Env. Both hosts must send, stream canonically and exercise reply menus through owned fixtures. `scripts/check_tessiven_model.mjs` qualifies actual Runtime/provider create, exact edit, history, deep-link reload, narrow/dark views, restart and same-thread continuation. `TestE2E_TessivenRealProviderCreateEditRestart` records context and tool receipts. Neither establishes native Desktop process management; isolated real service lifecycle and authority/unknown-effect checks cover that boundary. Temporary credentials are removed and source profiles stay byte-identical.

# Evidence

Env browser suites `tessiven-organization`, `tessiven-deferred-creation`, `tessiven-library`, `tessiven-directory-reference`, `tessiven-document` and `tessiven-lifecycle` verify deferred persistence, identity/retry isolation, drafts/references, prompts/layouts, picker scope, source and lifecycle actions. Desktop's `desktopShellServiceCanvasWindowIPC.ts` and main process own identity-only native request/ACK; native acceptance covers open/repeat/close/reopen and invalid rejection.
