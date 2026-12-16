---
type: UI Contract
title: Flower parent event timeline
tags: [ai, flower, subagent_manage, ui]
lifecycle: contract
reviewed_at: "2026-12-15"
---
# Summary

Floret owns canonical child reports/events and admission; UI owns pages/bodies/disclosure only. Reading wakes neither task. Every full read rechecks recipient authority and canonical fixed-range paging. The parent transcript merges messages, anchored decorations and events by published canonical_ordinal on the queried Path; received time is display-only.

A parent awaiting selected child results has one in-flight wait Activity with the selected targets. Other child receipts may appear while it remains open; neither an ordinary receipt nor elapsed wall time starts a parent turn.

# Contract

Published Floret v7.61.0 supplies optional parent_turn_id from canonical receipt order.

Reports use one Activity row with avatar, source, short label, received time and chevron. Only the source button opens the child. The rest of the row toggles inline details with the shared motion and scroll anchor. Status events have no disclosure. Long names truncate and headers reflow below 16rem.

Published reading nodes can carry a summary outside the retained event page. On expansion, the queried thread's reader supplies full text by event ID, sharing in-flight reads and keeping the body with its read state. A collapsed report requests nothing. Show loading, unavailable content or a read failure inline and retry the same event in place. Preserve whitespace and selection. Release unused pending reads, ignore late responses and discard cached bodies on thread change.

Explicit group expansion completes only its finite canonical receipt interval. Source notifications coalesce into the existing reader. A one-record frozen-leaf read validates ancestry before reusing settled non-interaction admission facts; unadmitted and all interaction receipts require status pages. A rejected old path triggers canonical interval replacement. Authorization and transport errors never establish ancestry. This avoids retransmitting an expanded settled archive on every source notification, without adding polling, subscriptions or a durable projection.

# Boundaries

[Subagent runtime](../ai/subagent-runtime.md#child-runtime) owns delivery, tool authorization and complete report reads. The timeline must not add an inbox, model-read receipt, transcript, lifecycle cache, or periodic refresh. It does not copy reports into model context; the canonical admission path does that at the next natural provider boundary.

# Evidence

- Browser tests cover published receipts inside and outside the current page, loading, retry, keyboard and pointer targets, scroll anchoring, themes and localized layouts.
- The SQLite fork scenario exercises bounded history and report reads through the production adapter and FlowerSurface, including failure, restart and navigation without additional provider requests.
- `redeven:internal/flower_ui/src/parentEvents.tsx` - Source.
