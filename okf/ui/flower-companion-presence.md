---
type: UI Contract
title: Redi companion presence, composer and motion
tags: [ui, flower, companion, presence, floret]
lifecycle: contract
reviewed_at: "2026-11-22"
---
# Summary

Collapsed Redi shows canonical work and local editor intent. A retained textarea preserves drafts, selection, IME and focus. Keep structured task identity and status readable. Opening work inspects the exact thread. Historical completions never trigger new feedback.

# Contract

## Presence
### Desktop island

Use list status and read visibility. Keep ≤12 volatile notices until identity/access changes. Skip baseline. Notify only on input/approval entry or active→terminal. Hover/filter preserves chat/focus without selection, detail reads or acknowledgements. Apply compact rules to previews.

### Status and live output

Order running, queued, attention, unread failure/cancellation/completion, unavailable, idle. Show title or actionable failure, extra count and localized badge. Omit duplicate title only for same or unselected thread. Keep accessible text. Chevron opens selection. Expand progress without raw thinking. Respect motion/color preferences and focus.

### Completion acknowledgement
Briefly replace an idle editor only for matching unexpired success observed running while collapsed. Exclude history, attention, queued-only or concurrent running/queued work.

### Observation and transport
Reuse workspace SSE/recovery. Expand for detail. Summaries never acknowledge reads.

### Composer precedence
Offer one pointer/keyboard target in order.

1. Pending decision.
2. Editor for draft, file, reference, focus or IME. Inspect if unavailable.
3. Running, queued, unread failure or eligible completion button.
4. Editor or read-only/unavailable inspection.

## Composer
Settings recovery replaces compact summary. Keep Retry and active Stop reachable. Expand to floating notices.

### Retained editor and explicit entry
Move one editor. Retain decisions and [priority](#presence). Opening never sends, retries or stops.

### Editor layout and growth
Leave toolbar left empty. Retain permission/model/reasoning in More during loading/errors. Place guidance/recovery above. Move toolbar with multiline growth without remounting editor or leaving gaps. Keep full starters on dedicated pages.

### Motion and surface treatment

Grow up/out from fixed bottom. Reverse exits without flashes or changes to clipping, border, geometry or editor. Use [shared material](surface-material.md), published forced colors and focus. More spans portals. Escape backs one level. Disable on exit. Gutter only expanded transcripts.

# Boundaries

Presence is read-only. [Activity companion](flower-activity-companion.md) owns placement/focus. Runtime owns recovery.

# Evidence

- `redeven:internal/flower_ui/src/flowerCompanionPresence.ts`
- `redeven:internal/envapp/ui_src/src/ui/activityFlowerSummary.ts` - Collapsed/expanded projection.
- `redeven:internal/envapp/ui_src/src/ui/FlowerSurface.companionEntry.browser.test.tsx` - Geometry, ten locales, input, motion and forced colors.
