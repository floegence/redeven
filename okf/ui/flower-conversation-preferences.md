---
type: UI Contract
title: Flower personal conversation preferences
tags: [ai, flower, preferences, composer, persistence]
lifecycle: contract
reviewed_at: "2026-12-15"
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

Personal `composer_predictions` defaults to true, including before the first preference write. A visible ordinary root Turn can trigger one additional billable request to the current model on completion. Disabling suggestions in Flower settings persists across restarts and unrelated preference changes. An empty, editable composer waits 300 ms. An existing draft, attachments, references, menu, active Goal, queue or pending interaction suppresses it. Historical opens never initiate sampling. Typing, composition, navigation and settings changes invalidate late results.

`POST /_redeven_proxy/api/ai/threads/{thread}/composer-prediction` requires full session access, the expected TurnID, RunID and settings revision. The service verifies the owner preference and current execution around a [read-only Floret sample](../ai/model-request-reuse.md#composer-predictions), with an eight-second deadline and up to 256 output tokens. The latest 256 attempt identities are held in memory. The response echoes both IDs and carries one plain line or null. Suggestions never enter history or drafts automatically. Tab or a tap inserts editable text, Escape dismisses it, and Send remains explicit.

Attachments in completed history use the same access checks and model-specific rendering as ordinary turns. The sampler reads stored tool images and authorized uploads without reopening workspace files or running tools. Models without native support receive the usual attachment manifests. If resolution fails, the service stops before sending a partial history to the model.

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
