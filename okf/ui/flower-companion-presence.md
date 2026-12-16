---
type: UI Contract
title: Flower companion presence, composer and motion
tags: [ui, flower, companion, presence, floret]
lifecycle: contract
reviewed_at: "2026-11-22"
---
# Summary

Collapsed Flower shows canonical work and local editor intent. A retained textarea preserves drafts, selection, IME and focus. Keep structured task identity and status readable. Opening work inspects the exact thread. Historical completions never trigger new feedback.

# Contract

## Presence
### Desktop island

Derive status and read visibility from the list. Keep ≤12 in-memory notices until identity/access changes. Skip baseline. Notify only on transitions to input/approval or active→terminal. Preserve focus and chat. Hover/filter never selects, reads detail or acknowledges. Require explicit engagement. Compact editor rules cover independent previews.

### Status and live output

Prioritize running, queued, attention, unread failure, unread cancellation, unread completion, unavailable then idle. Show structured title (or actionable failure), extra count and localized badge. Omit redundant title only for identical thread or no selection. Preserve accessible text. Chevron opens selection. Expand current progress without raw thinking. Preserve state/focus under reduced motion and forced colors.

### Completion acknowledgement
Only matching, unexpired success observed running while collapsed briefly replaces an idle editor. Exclude history, queued-only work, failure, cancellation, attention and concurrent running/queued work.

### Observation and transport
Reuse workspace SSE and recovery. Expand to request selected detail. Summaries never acknowledge reads.

### Composer precedence
Render one pointer and keyboard target in priority order.

1. Current pending decision over any draft.
2. Editor for draft, file, reference, focus or IME. Inspect when unavailable.
3. Eligible running, queued, unread failure or brief completion button.
4. Ordinary editor or read-only/unavailable inspection.

## Composer
Settings recovery replaces compact summary in place. Keep Retry and active Stop reachable. Expand into floating notices.

### Retained editor and explicit entry
Move one editor between views. Retain decision controls and [priority](#presence). Opening never sends, retries or stops.

### Editor layout and growth
Leave toolbar left empty. Keep permission/model/reasoning in More through loading/errors. Put guidance and recovery above. Grow multiline input with toolbar movement, preserving editor and removing gaps under short input. Keep full starters on dedicated pages.

### Motion and surface treatment

Grow upwards/outwards from stable bottom. Preserve clipping, border, geometry and editor on reversible exit without flashes. Use [shared material](surface-material.md), published forced colors and focus. Keep More ownership across portals. Escape backs one level. Exit disables immediately. Limit transcript gutters to expanded content.

# Boundaries

Presence is read-only. [Activity companion](flower-activity-companion.md) owns placement and focus; the shared runtime owns transport recovery.

# Evidence

- `redeven:internal/flower_ui/src/flowerCompanionPresence.ts`
- `redeven:internal/envapp/ui_src/src/ui/activityFlowerSummary.ts` - Collapsed/expanded projection.
- `redeven:internal/envapp/ui_src/src/ui/FlowerSurface.companionEntry.browser.test.tsx` - Shell geometry, ten locales, targets, keys, drafts, motion and forced colors.
