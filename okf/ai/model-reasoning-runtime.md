---
type: AI Runtime Contract
title: Model reasoning capability, selection and transport
tags: [ai, models, reasoning, providers]
lifecycle: contract
reviewed_at: "2026-12-09"
---
# Summary

One catalog and canonicalizer govern threads and frozen turns. Save only explicit [preferences](../ui/flower-conversation-preferences.md) and budgets by full model identity. Report failures separately. Preserve confirmed thread settings and retry snapshots.

# Contract

## Runtime capability
### Capability and transport
OpenAI-compatible Chat separates capability-selected reasoning fields from text and preserves whitespace.

Gemini Interactions uses `generation_config.thinking_level`. Budget-only uses model defaults. Keep signed thoughts in history. Display separate reasoning only. No invented controls for fixed/budget-only models.

### Default selection
Clients send Default unchanged. On create, edit and each Turn, `config.CanonicalAIReasoningSelection` omits budget-free Default without verified controls, even in personal memory. Reject budgets, Off, On and named efforts there.

### Settings ownership
Redeven owns thread model, reasoning and permissions. Admission is historical. `current_model_id` seeds threads.

### Automatic titles
Floret v7.26.0 isolates title reasoning/output limits. [Live timeline](../ui/flower-live-timeline.md) owns title status, persistence and workspace summaries.

## Selection controls
Retain explicit Off on new-thread remount and attachment preparation. Confirmed non-reasoning clears unsupported intent. Share one ordered localized list with distinct Default.

| Capability | Control |
| --- | --- |
| Boolean | Default, supported Off, On |
| Named efforts | Default, supported Off, declared levels only |
| Token budget | Bounded input, clear to reset |
| Fixed thinking | Noninteractive Always on |
| Unknown thinking controls | Noninteractive Model controlled with explanation |
| No reasoning | No control |

# Boundaries

Environment and Desktop RPC share controls across renames. Preserve storage lineage and preference owner. Continue on the [immutable Turn surface](floret-thread-runtime.md) without overrides.

# Evidence

- `redeven:internal/config/ai_reasoning_catalog.go` - Catalog.
- `redeven:internal/ai/initial_turn_reasoning_test.go` - Initial turn.
- `redeven:internal/envapp/ui_src/src/ui/FlowerSurface.reasoningSelection.browser.test.tsx` - Cold load, intent, failed save/remount and ownership.
