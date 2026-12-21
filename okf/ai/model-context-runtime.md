---
type: AI Runtime Contract
title: AI model and context runtime
tags: [ai, models, context, providers]
quality_exception: Unified model-context contract linking provider mapping, immutable provider checkpoints, usage accounting, compaction, and Desktop source compatibility.
lifecycle: contract
reviewed_at: "2026-11-01"
---
# Summary

Redeven merges model/reasoning preferences without disturbing other choices and owns credentials, gateway selection and one-shot `/compact` mapping. Floret owns provider-visible context, compaction identity and results, and opaque continuation across requests.

# Contract

## Request output budgets
Separate Floret `ModelMaxOutputTokens` capability from input limits, output reserve and request `MaxOutputTokens`.

## Mechanism
[Reasoning](model-reasoning-runtime.md#runtime-capability) covers streams, replay and frozen settings. Reject unsupported state before HTTP. Diagnose by wire mode, Floret event type/time and batch index/size.

## Prompt and repository rule sources
[Task, recovery and full rule admission policy](flower-prompt-and-rule-sources.md).

## Related provider history
[Lineage and unavailable tools](model-provider-surface-and-history.md).

## Related context usage
[Budgets, pressure and capacity failures](model-context-usage-and-compaction.md#usage-and-recovery).

# Boundaries

Diagnostics and live projections confer no scheduling, lifecycle or provider-state authority.

# Evidence

- `redeven:internal/ai/floret_provider.go:55` - Deltas become events without direct writes.
- `redeven:internal/ai/prompt_builder.go` - Prompt.
