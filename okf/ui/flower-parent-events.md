---
type: UI Contract
title: Redi parent event timeline
tags: [ai, flower, subagent_manage, ui]
lifecycle: contract
reviewed_at: "2026-12-15"
---
# Summary

Merge parent messages, decorations and events by published `canonical_ordinal` on the queried Path. Floret owns child reports, events and admission. Receipt time is display-only. Recheck recipient rights and fixed ranges without waking tasks.

One in-flight wait Activity for selected children can coexist with other receipts. Neither receipts nor time alone starts a parent turn.

# Contract

Floret v7.61.0 derives optional `parent_turn_id` from receipt order.

Show avatar, source, label, time and chevron. Source opens child. Elsewhere toggle anchored details with shared motion, except status events. Truncate names and reflow below 16rem.

Read by event ID even off-page. Cache body and state together. Preserve whitespace/selection. Show inline loading, unavailable, failure or same-event Retry. Collapse requests nothing. Release unused reads, reject late results and clear on thread change.

Expand finite intervals only. Coalesce notifications. Before reusing settled non-interaction admission check one frozen-leaf ancestry record. Otherwise require status pages. Replace rejected paths by canonical interval. Auth/transport errors prove no ancestry. Avoid archive retransmission.

# Boundaries

[Subagent runtime](../ai/subagent-runtime.md#child-runtime) owns delivery, authority and reports. Only canonical admission informs the next provider boundary. No extra inbox, receipt, transcript, lifecycle cache, polls or subscriptions.

# Evidence

- Browser tests cover paged receipts, retry, keyboard/pointer, anchoring, themes and locales.
- SQLite fork tests bounded production reads in FlowerSurface through failure, restart and navigation without new provider requests.
- `redeven:internal/flower_ui/src/parentEvents.tsx`
