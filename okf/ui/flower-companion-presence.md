---
type: UI Contract
title: Flower companion presence, composer and motion
tags: [ui, flower, companion, presence, floret]
lifecycle: contract
reviewed_at: "2026-11-16"
---
# Summary

Collapsed Flower projects canonical work and local editor intent. One retained textarea preserves drafts, selection, IME and focus. Historical completion never becomes new feedback. Structured task identity and status remain readable in the compact row, while opening work selects its exact thread without submitting or changing execution.

# Contract

## Presence
### Status and live output
Canonical priority is running, queued, attention, unread failure, unread cancellation, unread completion, unavailable, idle. Collapsed task entries show a title, an additional-task count and a localized status badge. The Flower/chevron button opens conversation selection. Omit its selected title only when the summary displays that exact selected thread's title, or there is no selection; matching title text alone never establishes identity. Distinct or unknown task targets retain the selected conversation title beside the task summary. When available, actionable failure detail replaces the summary title and the switcher retains the selected title. Title, detail and state come from structured presence, never parsed sentences; complete copy remains accessible and available on hover when the row truncates. Text truncates before status. The same row fits the 24px Terminal anchor; expanded controls retain touch sizing. Expanded/full Flower retain current-run live progress without raw thinking. Reduced motion removes animation; forced colors retain state text and focus boundaries.

### Completion acknowledgement
Only a matching successful run observed running while collapsed may temporarily replace an idle editor with completion feedback. Exclude history, queued-only work, failures, cancellation, attention, expired/mismatched runs and completion with other running/queued work. Feedback is ephemeral.

### Observation and transport
Use the shared workspace SSE; summaries cannot invent personal read state. Expansion requests current selected detail without a second stream; disconnect uses existing recovery.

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
One shell grows upward/outward in width and height, preserving bottom edge, border, background and clipping. Close dissolves detail before compact layout; reversal follows current phase. Exit keeps fixed coordinates and Activity height, without origin flashes. Published forced-color and focus indicators remain. Composer disclosures follow [shared surface material](surface-material.md): portaled nested menus retain More ownership, Escape returns focus one level at a time, and exits stop accepting input immediately. Collapsed content uses only its compact composer inset; transcript/activity gutters apply to expanded content and cannot push the entry icon away from the left edge.

# Boundaries

Presence is read-only. [Activity companion](flower-activity-companion.md) owns placement and focus; the shared runtime owns transport recovery.

# Evidence

- `redeven:internal/flower_ui/src/flowerCompanionPresence.ts` - Source.
- `redeven:internal/envapp/ui_src/src/ui/activityFlowerSummary.ts` - Collapsed versus expanded summary projection.
- `redeven:internal/envapp/ui_src/src/ui/FlowerSurface.companionEntry.browser.test.tsx` - Real shell geometry, ten locales, task targets, keyboard, drafts, reduced motion and forced colors.
