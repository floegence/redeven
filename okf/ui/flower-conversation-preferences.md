---
type: UI Contract
title: Redi personal conversation preferences
tags: [ai, flower, preferences, composer, persistence]
lifecycle: contract
reviewed_at: "2026-12-20"
---
# Summary

Remember explicit model, directory and per-model reasoning choices per authenticated namespace, endpoint and user. Apply authoritative settings revision at the source without reloading shared models. Other surfaces refresh saved preferences independently.

# Contract

## Ownership and persistence
Schema v11 owns `ai_conversation_preferences`. Atomic v10→v11 checks both shapes and preserves data without deriving defaults from history. Missing stable scope grants no cross-user defaults.

## Global settings
Settings → Redi separates personal defaults and runtime profile. Reuse composer adapter, CAS endpoint, model directory, reasoning control and scoped picker. Opening saves nothing. Fence by scope, connection generation and rights. Composer shares this store.

Omitted model preserves choice. Empty ID restores inheritance even configured-only. Reset directory independently. Reasoning requires model identity.

## Message suggestions

Personal `composer_predictions` defaults on. Sample once after 300 ms per visible ordinary root reply with empty editor, never on history open. Sparkle or Cmd/Ctrl+/ requests a message or caret insertion even in history, taking over matching work. Repeats may cost extra.

Both empty-editor triggers sample one optional draft. Compare goal with full reply and prior results including tables/lists. Default to null for complete goals, ambiguity, decisions or consent. Consider revision or reuse only for unmet goals per intended use or feedback. Preserve target and constraints. Deduplicate requests by meaning within prompt.

Full-access `POST /_redeven_proxy/api/ai/threads/{thread}/composer-prediction` verifies completed TurnID, RunID and settings revision around a [read-only sample](../ai/model-request-reuse.md#composer-predictions) (30 s, ≤4,096 output tokens). Validate JSON without changing response format. Only `trigger: manual` plus fresh `request_id` can share multiline `before_cursor` and `after_cursor`. Keep 256 IDs per trigger. Return source IDs, manual request ID and one line (≤160 characters, ≤50,000 total) or null.

Suppress for selection, IME, commands, staged files, refs, menus, active Goals, pending decisions or queue. Edits, caret, navigation and settings changes invalidate. Tab/tap inserts editable text. Escape cancels. Enter sends actual input only. Float overflow and notices above editor without resizing.

Include authorized history images and text-model upload manifests. Resolution failures block dispatch.

## Selection events
Patch explicit choices after successful thread edits. Memory failures never undo them. Distinguish absent from explicit Default. Keep Default/budget and Off/budget.

## Drafts and admission
Separate draft overrides from admission. Never seed from past selection. Without chosen/remembered reasoning freeze explicit Default across root launch retries. Server [canonicalization](../ai/model-reasoning-runtime.md#runtime-capability) governs capability. Respect busy, queued and unresolved-input restrictions.

## Concurrency and failure
Serialize patches against latest revision. CAS atomically. Return 409 on stale writes without retry. Fence by target/model. Refresh catalogs only on configuration change. Keep composer mounted.

# Boundaries

One Redeven store uses published Floret capabilities. Runtime catalogs, filesystem scope, Thread settings and immutable Turn execution govern admission. Recover via model/directory pickers.

# Evidence

- `redeven:internal/ai/conversation_preferences.go`
- `redeven:internal/ai/composer_prediction.go`
- `redeven:internal/ai/composer_prediction_test.go` - Isolation and live checks.
- `redeven:internal/ai/composer_prediction_cache_live_test.go` - Sol wire/cache timing.
- `redeven:internal/ai/composer_prediction_attachments_test.go` - History manifests.
- `redeven:internal/envapp/ui_src/src/ui/FlowerSurface.composerPrediction.browser.test.tsx` - Cancellation.
