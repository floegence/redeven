---
type: UI Contract
title: Redi personal conversation preferences
tags: [ai, flower, preferences, composer, persistence]
lifecycle: contract
reviewed_at: "2026-12-20"
---
# Summary

Explicit model, directory and model-owned reasoning choices are remembered per authenticated namespace, endpoint and user. The originating surface consumes its authoritative response/settings revision without reloading shared model resources; other surfaces refresh persisted preferences.

# Contract

## Ownership and persistence
`ai_conversation_preferences` belongs to product schema v11. Transactional v10→v11 validates source/target shapes, preserves data and never infers preferences from old threads. Missing stable scope cannot read another user's defaults.

## Global settings
Settings → Redi separates personal defaults from runtime profile. Reuse composer adapter, CAS endpoint, model directory, reasoning control and scoped picker. Opening saves no fallbacks. Fence completions by scope, connection generation and permissions. Composer selections update the same memory.

Omit model to preserve choice. Empty ID restores inheritance even in configured-only mode. Directory resets independently. Reasoning edits require model identity.

## Message suggestions

Personal `composer_predictions` persists, default on. Automate once per visible ordinary root reply after 300 ms with empty editor, never on history open. Sparkle or Cmd/Ctrl+/ manually requests a message or caret insertion even in history, taking over matching work. Repeats may cost extra.

Both empty-editor triggers request an optional draft in one sample. Check the user's goal against the full reply and earlier results, including lists and tables. Default to null for completed goals, ambiguous next steps, decisions or consent. For an unmet goal, consider whether the user's intended use or feedback calls for revising or reusing an existing result. Preserve the target and relevant constraints. Reject duplicate requests by meaning within the same prompt.

`POST /_redeven_proxy/api/ai/threads/{thread}/composer-prediction` requires full access. Verify the completed TurnID, RunID and settings revision around a [read-only sample](../ai/model-request-reuse.md#composer-predictions) (30 s, up to 4,096 output tokens). Validate JSON without changing the source response format. Only `trigger: manual` with a fresh `request_id` may share multiline draft text split into `before_cursor` and `after_cursor`. Remember 256 recent identities per trigger. Return source IDs, manual request ID and one line (≤160 characters, ≤50,000 total) or null.

Suppress during selection, IME, commands, staged files, references, menus, active Goals, pending interactions or queued work. Invalidate on edits, caret movement, navigation or settings changes. Tab/tap inserts editable text. Escape cancels/dismisses. Enter sends actual input only. Float overflowing suggestions and notices above editor without resizing.

Render authorized history normally, including stored tool images and text-model upload manifests. Resolution failures block dispatch.

## Selection events
Patch only explicit selections after successful thread edits. Memory failures cannot undo them. Distinguish explicit Default from absence. Preserve Default/budget and Off/budget.

## Drafts and admission
Separate draft overrides from admitted values. Never seed from previous selection. Without chosen or remembered reasoning freeze explicit Default at root launch across retries. Server [canonicalization](../ai/model-reasoning-runtime.md#runtime-capability) governs capability. Respect busy, queued and unresolved-input edit restrictions.

## Concurrency and failure
Serialize captured patches against latest revision. Merge atomically by compare-and-set. Return 409 on stale writes without retry. Fence late replies by captured target/model. Only configuration changes refresh catalogs, keeping the composer mounted during selection.

# Boundaries

Redeven owns one preference store using published Floret capabilities. Runtime catalogs, filesystem scope, Thread settings and immutable Turn execution govern admission. Recover through existing model/directory pickers.

# Evidence

- `redeven:internal/ai/conversation_preferences.go`
- `redeven:internal/ai/composer_prediction.go` - Sampling/validation.
- `redeven:internal/ai/composer_prediction_test.go` - Isolation and live qualification.
- `redeven:internal/ai/composer_prediction_cache_live_test.go` - Opt-in Sol wire, cache and timing.
- `redeven:internal/ai/composer_prediction_attachments_test.go` - History images, uploads and manifests.
- `redeven:internal/envapp/ui_src/src/ui/FlowerSurface.composerPrediction.browser.test.tsx` - Editor and cancellation.
