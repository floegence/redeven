---
type: UI Contract
title: Flower parent event timeline
tags: [ai, flower, subagent_manage, ui]
lifecycle: contract
reviewed_at: "2026-12-15"
---
# Summary

Floret owns child reports/events and admission. Merge parent messages, anchored decorations and events by published `canonical_ordinal` on the queried Path. Received time is display-only. Reads recheck recipient authority and canonical fixed ranges without waking either task.

Show one in-flight wait Activity for selected children. Other receipts may appear. Neither ordinary receipts nor elapsed time start a parent turn.

# Contract

Floret v7.61.0 derives optional `parent_turn_id` from receipt order.

One Activity row shows avatar, source, label, received time and chevron. Source alone opens child. Elsewhere toggle anchored inline detail with shared motion. Status events never expand. Truncate long names and reflow below 16rem.

Expand even off-page summaries by event ID via shared thread reader. Cache body with read state. Preserve whitespace/selection and show inline loading, unavailable, failure or same-event Retry. Collapse requests nothing. Release unused reads, ignore late results and clear bodies on thread change.

Expand only finite receipt intervals. Coalesce notifications. Verify ancestry with one frozen-leaf record before reusing settled non-interaction admission. Unadmitted and interaction receipts require status pages. Replace rejected paths by canonical interval. Auth/transport errors prove no ancestry. Avoid archive retransmission.

# Boundaries

[Subagent runtime](../ai/subagent-runtime.md#child-runtime) owns delivery, authorization and full reports. Only canonical admission supplies context at next natural provider boundary. UI adds no inbox, receipt, transcript, lifecycle cache, polling or subscription.

# Evidence

- Browser tests cover published receipts inside and outside the current page, loading, retry, keyboard and pointer targets, scroll anchoring, themes and localized layouts.
- The SQLite fork scenario exercises bounded history and report reads through the production adapter and FlowerSurface, including failure, restart and navigation without additional provider requests.
- `redeven:internal/flower_ui/src/parentEvents.tsx` - Source.
