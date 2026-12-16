---
type: AI Runtime Contract
title: AI model and context runtime
tags: [ai, models, context, providers]
quality_exception: Unified model-context contract linking provider mapping, immutable provider checkpoints, usage accounting, compaction, and Desktop source compatibility.
lifecycle: contract
reviewed_at: "2026-11-01"
---
# Summary

Redeven owns model and reasoning preferences, credentials, gateway selection and one-shot `/compact` input mapping. Merge settings without overwriting unrelated choices. Floret owns provider-visible context, compaction identity and results, and opaque continuation.

# Contract

## Request output budgets
Pass capability as Floret `ModelMaxOutputTokens`, distinct from input limits, output reservation and explicit request `MaxOutputTokens`.

## Mechanism
[Reasoning](model-reasoning-runtime.md#runtime-capability) governs capabilities, streams, replay and frozen settings. Reject unsupported state before HTTP. Diagnose serialization, single-call output, approval, dispatch and completion by wire mode and Floret event type, time, batch index and size.

## Prompt and repository rule sources
Follow [Flower policy](flower-prompt-and-rule-sources.md) for tasks, interaction, recovery, complete rule reads and context admission.

## Related provider history
See [native history](model-provider-surface-and-history.md) for rendering lineage and unavailable tools.

## Related context usage
See [usage and compaction](model-context-usage-and-compaction.md#usage-and-recovery) for budgets, pressure and capacity failures.

# Boundaries

Diagnostics and live projections confer no scheduling, lifecycle or provider-state authority.

# Evidence

- `redeven:internal/ai/floret_provider.go:55` - Provider deltas become Floret events, never direct product-state writes.
- `redeven:internal/ai/prompt_builder.go` - Source.
