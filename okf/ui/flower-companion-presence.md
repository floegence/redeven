---
type: UI Contract
title: Flower companion presence, composer and motion
tags: [ui, flower, companion, presence, floret]
lifecycle: contract
reviewed_at: "2026-11-22"
---
# Summary

Collapsed Flower projects canonical work and local editor intent. One retained textarea preserves drafts, selection, IME and focus. Historical completion never becomes new feedback. Structured task identity and status remain readable in the compact row, while opening work selects its exact thread without submitting or changing execution.

# Contract

## Presence
### Desktop island

Project compact status and thread read visibility from the existing list, not transcript text. Retain ≤12 notifications in memory, clearing on identity/access change. Baseline is silent. Only transitions to pending input/approval or active→terminal produce notices; never steal focus or interrupt chat. Hover/filter neither selects/reads detail nor acknowledges content. Only explicit action engages Flower. Compact editor rules below apply to independent file previews.

### Status and live output

Priority: running, queued, attention, unread failure, unread cancellation, unread completion, unavailable, idle. Show structured title, additional count and localized badge; actionable failure may supply title. Keep full accessible text; omit redundant title only for same exact thread or no selection. Chevron opens selection. Expanded view retains current-run progress without raw thinking. Reduced motion/forced colors preserve state/focus.

### Completion acknowledgement
Only a matching successful run observed running while collapsed may temporarily replace an idle editor with completion feedback. Exclude history, queued-only work, failures, cancellation, attention, expired/mismatched runs and completion with other running/queued work. Feedback is ephemeral.

### Observation and transport
Use the shared workspace SSE; summaries cannot invent read acknowledgements. Expansion requests current selected detail without a second stream; disconnect uses existing recovery.

### Composer precedence
One derived entry owns rendering and click/keyboard target:
1. Current-thread pending decision, regardless of question type or draft.
2. Ordinary editor for draft, attachment, reference, focus or IME; inspection if editing unavailable.
3. Eligible running, queued, unread-failure or ephemeral-completion target button.
4. Ordinary editor or read-only/unavailable inspection.

## Composer
Settings recovery replaces the compact summary in the same bounded row; Retry and active Stop stay reachable. Expanded recovery uses the floating notice stack.

### Retained editor and explicit entry
The ordinary editor moves between compact/detail presentations. Decisions retain their controls and [priority](#presence); opening a task inspects its exact thread without submitting, retrying or stopping work.

### Editor layout and growth
Toolbar left stays empty; permission/model/reasoning remain in More during loading/errors. Recovery/guidance sit above the editor. Short input leaves no blank space beneath the toolbar; multiline growth moves it without replacing the editor. Dedicated pages retain complete starter suggestions.

### Motion and surface treatment

Grow upward/outward from stable bottom edge. Retain clipping, border, geometry and editor through reversible exit; no origin flashes. Use [shared material](surface-material.md) and published forced colors/focus. Nested portals retain More owner, Escape returns one level, exit becomes inert immediately. Transcript gutters apply only to expanded content, never shift the compact entry.

# Boundaries

Presence is read-only. [Activity companion](flower-activity-companion.md) owns placement and focus; the shared runtime owns transport recovery.

# Evidence

- `redeven:internal/flower_ui/src/flowerCompanionPresence.ts` - Source.
- `redeven:internal/envapp/ui_src/src/ui/activityFlowerSummary.ts` - Collapsed versus expanded summary projection.
- `redeven:internal/envapp/ui_src/src/ui/FlowerSurface.companionEntry.browser.test.tsx` - Real shell geometry, ten locales, task targets, keyboard, drafts, reduced motion and forced colors.
