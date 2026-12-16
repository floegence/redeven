---
type: AI Runtime Contract
title: Model reasoning capability, selection and transport
tags: [ai, models, reasoning, providers]
lifecycle: contract
reviewed_at: "2026-12-09"
---
# Summary

One catalog and canonicalizer govern saved threads and immutable turns. [Preferences](../ui/flower-conversation-preferences.md) store explicit choices and budgets by full model identity. Only explicit edits save. Report failures separately, preserving confirmed thread settings and retry snapshots.

# Contract

## Runtime capability
### Capability and transport
OpenAI-compatible Chat emits only capability-selected response fields as reasoning. Preserve whitespace and keep reasoning separate from body text.

Gemini Interactions uses `generation_config.thinking_level`. Budget-only Gemini follows model defaults. Keep signed thoughts in native history and display only separate reasoning content. Never invent levels or toggles for fixed or budget-only models.

### Default selection
Send Default unchanged from clients. On thread creation, edit and each Turn, `config.CanonicalAIReasoningSelection` maps budget-free Default to omission for models without verified controls. Store and send no choice there, including in personal memory. Reject budgets, Off, On and named efforts for those models.

### Settings ownership
Redeven owns thread model, reasoning and permissions. Admission permission is historical only. `current_model_id` initializes future threads.

### Automatic titles
Floret v7.26.0 isolates title reasoning and output limits from thread and response policy. The [live timeline](../ui/flower-live-timeline.md) owns title status, persistence and workspace summaries.

## Selection controls
Preserve explicit Off through new-thread remount and attachment preparation. Confirmed non-reasoning selection clears unsupported draft intent. Share one ordered localized list with distinct Default.

| Capability | Control |
| --- | --- |
| Boolean | Default, supported Off, On |
| Named efforts | Default, supported Off, declared levels only |
| Token budget | Bounded input; clearing removes override |
| Fixed thinking | Noninteractive Always on |
| Unknown thinking controls | Noninteractive Model controlled with explanation |
| No reasoning | No control |

# Boundaries

Environment and Desktop RPC share controls regardless of model rename. Keep existing storage lineages and preference owner. Continuation follows the [immutable Turn surface](floret-thread-runtime.md) without answer overrides.

# Evidence

- `redeven:internal/config/ai_reasoning_catalog.go` - Source.
- `redeven:internal/ai/initial_turn_reasoning_test.go` - Tests.

- `redeven:internal/envapp/ui_src/src/ui/FlowerSurface.reasoningSelection.browser.test.tsx` - Cold load, explicit intent, failed save/remount and ownership.
