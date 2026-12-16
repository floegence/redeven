---
type: UI Contract
title: Flower personal conversation preferences
tags: [ai, flower, preferences, composer, persistence]
lifecycle: contract
reviewed_at: "2026-12-16"
---
# Summary

Explicit model, directory and model-owned reasoning choices are remembered per authenticated namespace, endpoint and user. The originating surface consumes its authoritative response/settings revision without reloading shared model resources; other surfaces refresh persisted preferences.

# Contract

## Ownership and persistence
`ai_conversation_preferences` belongs to product schema v11. Transactional v10→v11 validates source/target shapes, preserves data and never infers preferences from old threads. Missing stable scope cannot read another user's defaults.

## Global settings
Env App Settings → Flower exposes personal defaults separately from the runtime model profile. It reuses the composer adapter and CAS endpoint, model directory, reasoning control and scoped directory picker. Opening never writes effective fallbacks; each explicit selection patches only its chosen field. Scope, connection generation and current permissions fence late completions. Composer choices remain direct shortcuts to this same memory.

An omitted model field preserves the stored choice. An explicit empty model ID restores inheritance, including in configured-models-only mode. Resetting the working directory is independent. Reasoning edits still require a model identity.

## Message suggestions

Personal `composer_predictions` defaults on and persists across restarts. It controls automatic requests only, once per visible ordinary root reply after 300 ms with an empty editor. Opening history never triggers one. The sparkle button or Cmd/Ctrl+/ in the editor requests a message or an insertion at the caret, even in history. It takes over matching automatic work. Requesting another suggestion may incur another charge.

`POST /_redeven_proxy/api/ai/threads/{thread}/composer-prediction` requires full access. Verify the completed TurnID, RunID and settings revision around a [read-only sample](../ai/model-request-reuse.md#composer-predictions) (30 s, up to 4,096 output tokens). Validate JSON without changing the source response format. Only `trigger: manual` with a fresh `request_id` may share multiline draft text split into `before_cursor` and `after_cursor`. Remember 256 recent identities per trigger. Return source IDs, manual request ID and one line (≤160 characters, ≤50,000 total) or null.

Selections, composition, commands, staged attachments, references, menus, active Goals, pending interactions and queued work suppress requests. Edits, caret movement, navigation and settings changes invalidate results. Tab or a tap inserts editable text. Escape cancels or dismisses. Enter sends only actual input. Notices and suggestions that cannot fit inline float above the editor without resizing it.

History uses ordinary authorized media rendering, including stored tool images and upload manifests for text models. Resolution failures stop sampling before dispatch.

## Selection events
Patch only the chosen field. Existing-thread edits must succeed before saving memory; memory failure cannot roll back confirmed thread state. Explicit Default differs from absent memory; Default/budget and Off/budget semantics remain.

## Drafts and admission
Draft overrides remain distinct from effective model/directory admission values; old selection cannot seed a new draft. Without explicit/remembered reasoning, root launch freezes explicit Default so retries cannot acquire later memory. Server [canonicalization](../ai/model-reasoning-runtime.md#runtime-capability) owns model capability. Existing busy/queued/unresolved-input edit restrictions apply.

## Concurrency and failure
Adapters serialize captured patches and load latest revision; the store atomically merges with compare-and-set. Stale writes return 409 without auto-retry. Captured target/model identity fences late responses against navigation or retargeting.

Catalog refresh is reserved for configuration changes, preventing model/reasoning selection from replacing the composer with loading UI.

# Boundaries

This is Redeven product preference policy using already published Floret capabilities, not a generic upstream settings framework. Runtime catalogs, filesystem scope, canonical Thread settings, and immutable Turn execution remain authoritative. Model and directory recovery reuse the model selector and directory picker; there is no second preference database or automatic conflict retry.

# Evidence

- `redeven:internal/ai/conversation_preferences.go` - Personal settings.
- `redeven:internal/ai/composer_prediction.go` - Sampling and output validation.
- `redeven:internal/ai/composer_prediction_test.go` - Provider isolation and live qualification.
- `redeven:internal/ai/composer_prediction_cache_live_test.go` - Opt-in Sol wire comparisons, native cache reports and timings.
- `redeven:internal/ai/composer_prediction_attachments_test.go` - Historical tool images, upload ownership and manifest rendering.
- `redeven:internal/envapp/ui_src/src/ui/FlowerSurface.composerPrediction.browser.test.tsx` - Editor interaction and cancellation.
