---
type: UI Contract
title: Tessiven canvas navigation, relationships and Flower reading
tags: [ui, tessiven, graph]
lifecycle: contract
reviewed_at: "2026-11-15"
---
# Summary

Published Floe owns graph layout, routing and interaction mechanics. Tessiven supplies topology, document navigation, lifecycle actions and Flower context. Adapters preserve identity and selection; failures stay visible without switching routes. Reading saved documents never changes revisions or resource authority.

# Contract

## Canvas surfaces
Connected environments follow [scoped operations](../ai/tessiven-runtime-operations.md#runtime-operations). Distinct infrastructure responsibilities have distinct icons; repeated instances share an icon.

### Canvas lifecycle actions
Cards have a persistent accessible More control separate from Open. Cards and detail headers use Floe menus for Archive/Unarchive and destructive Delete. Separators are separate items, never action flags. Read-only users cannot mutate; archiving reversibly moves a canvas between active/archived lists.

Delete confirmation names the exact canvas and explains permanent removal of versions and Flower conversations, preserving real services and referenced files/directories. Cancel/Escape do nothing. Submission fixes target/version and blocks dismissal. Busy/stale failures remain in the dialog: settle work or cancel and review the latest version. Partial cleanup retains explicit retry across restart. Success returns the selected view to the library and releases cached Flower state; event invalidation also closes externally deleted canvases. [Storage lifecycle](../architecture/tessiven-canvas-contract.md#permanent-deletion) owns cleanup.

### Empty canvas prompts
New canvas opens a local composer draft, without creating a canvas, version or conversation. Returning/reopening retains that draft within the page lifetime; examples, references and empty sends never persist. No history/export/lifecycle actions appear before creation. Existing empty canvases are preserved.

First explicit Send (or Goal submission) resolves the draft through the existing idempotent create endpoint. A stable local scope retains text/references across real identity assignment; no provisional canvas ID crosses the API. Frozen turn input and provisional settings receive the real canvas/context before canonical admission. Create retries keep one request/payload; admitted-turn retries use the canonical outbox. Late completion updates its original session without navigating another view.

One heading and compact examples fill/focus the same composer without sending. Complete localized prompts name the current Tessiven canvas, components, relationships, validation/save and evidence/operation boundaries. Send performs no hidden prompt expansion.

Illustrative architecture claims no real resources or required project directory. Connected-service examples use authorized read-only discovery and disclose uncertainty. Examples wrap above the measured composer. Submission hides them immediately, leaving the empty graph until saved content arrives; existing conversations never redisplay them.

Reference directory is available in fresh/existing conversations. Flower's published picker and draft-reference owner retain text and working directory. Confirmation adds a removable normalized/deduplicated absolute directory without sending; cancel/failure adds nothing. Canvas, filesystem scope or interaction changes close stale pickers instead of retargeting them.

## Navigation and rendering
Canvas/thumbnail share Floe direction, layers and visibility. Saved positions order within rank; isolated positioned nodes count toward fit. Initial listing, event subscription and deep links wait for Environment authenticated resource access, not merely HTTP binding. Reconnect never replays consumed navigation or resets later selection; no second connection or queued mutation is introduced.

Overview/thumbnails paint root scope, one directed connector per root endpoint pair, retaining internal relationships without group self-loops even while focusing a host. Expand/collapse all reflows once, preserves the selected object or enclosing group and never saves a version. Large-graph tests count actual grouped and ungrouped hosts.

## Document reading
View document lazily shows exact saved YAML in Floe's read-only themed code viewer with line numbers, guides, folding/find, default wrap and explicit wrap toggle. Escape closes find before dialog. Filename identifies canvas/version; copy/export preserve original bytes. Plain source stays readable during loading; clipboard failures stay visible. Inspection never changes versions.

## Relationship summaries
Canonical root endpoints, granularity, kind, exact protocol and locality determine aggregation. Canvas/thumbnail share projections; raw relation counts do not expand every group header. Hover/focus never opens popups and lists never silently truncate at 100 references.

## Flower replies
One opaque themed surface spans title/transcript/composer with restrained border/shadow and spacing. End padding keeps final choices readable; actions stay outside fading.

Each canvas owns multiple conversations and exactly one active root. More offers new/history (active indicator), settings, subagents, available Computer actions and files. Desktop permits exact query-free flower-threads GET through the existing Runtime adapter. Activate history before opening composer; new drafts replace active identity only at canonical admission. Returning retains drafts; copy/export/explicit fork remain shared across hosts.

Root/child work blocks switching/new; server rejects stale activation without cancelling work or losing selection/errors. Live canvas metadata owns activation. Late admission refreshes it instead of reposting selection. Visibility/navigation preserves drafts. Ordinary navigation never renders canvas conversations through stale ThreadID or live receipts. Existing content waits for product metadata; provisional create receipts retain submitted ownership. Messages, tools, questions, approvals and errors remain canonical; existing canvases open the combined window directly.

# Boundaries

iOS bundles shared TessivenGraph and published Floe. Validate data-only loading/rendered/failure/immutable-selection messages against canvas/version/objects before native details or Flower. Ask Flower focuses without sending; popup/native opening failure never silently selects another route.

Authored groupLayouts use Floe's shared mapper, never a second engine/menu. Browsing changes scenes, not topology/versions. Worker faults cannot invent routes; culling cannot alter inspectable models. Native hosts share summary browsing, exact-object callbacks and foundation/graph styles. Canonical indexes/Sets bound aggregation without duplicate routers.

### Product verification
Rendered fixtures/dev-server HTTP success are not connected Env acceptance. Both hosts must send a turn, show canonical streaming and exercise the compact reply menu through owned fixtures. `scripts/check_tessiven_model.mjs` qualifies actual Runtime/provider create, exact edit, history, deep-link reload, narrow/dark views, restart and same-thread continuation. `TestE2E_TessivenRealProviderCreateEditRestart` records context and tool receipts. Neither establishes native Desktop process management; isolated real service lifecycle and authority/unknown-effect checks cover that boundary. Temporary credentials are removed and source profiles stay byte-identical.

# Evidence

Env browser suites `tessiven-deferred-creation`, `tessiven-library`, `tessiven-directory-reference`, `tessiven-document` and `tessiven-lifecycle` verify deferred persistence, identity/retry isolation, drafts/references, prompts/layouts, picker scope, source and lifecycle actions. Desktop's `desktopShellServiceCanvasWindowIPC.ts` and main process own identity-only native request/ACK; native acceptance covers open/repeat/close/reopen and invalid rejection.
