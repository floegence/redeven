---
type: UI Contract
title: Redi timeline ordering
tags: [ui, flower, timeline, ordering]
lifecycle: contract
reviewed_at: "2026-12-19"
---
# Summary

Redi renders Floret ordered facts using stable item, TurnID and RunID identities. Captured ordinary input appears immediately; only that draft is consumed. Queued inputs stay in the dock. Canonical request-key confirmation preserves mounted rows without duplicates, and summaries never author timeline detail.

# Contract

Order public items and parent events by Floret `canonical_ordinal` (v7.61.0+).

Pages position committed tools and compaction dividers. Update dividers in place with host-authorized actions. Append [tool calls](flower-tool-sequences.md#progressive-completion) and subsequent drafts only at a shared observation/root/process journal leaf. Preserve interaction on refresh. On concurrent write discard mixed siblings and reread together at witnessed leaf without polling.

Show Cancel/Reject on affected turn/tool.

# Boundaries

Receipts prove delivery, matching user/steering/queue facts admission. Reconcile scoped outbox key on publication/reconnect. Keep one bubble per submission every frame, even for identical texts. Prefer live row or retain preview until matching bubble mounts.

Spin until receipt or canonical admission (static ring for reduced motion). Show clock on admitted steering bubble until application or cancellation. Show recorded cancellation reason. On retry invalidate hydrated status on changed details digest even at equal revision.

Floret owns IDs, ordinals, queue and terminal state. Preserve monotonic ViewVersion.

Show one follow-up answer per thread/interaction ID. Show only the redaction marker for secrets. Recover lost receipts by reading. Keep preview after published process and before final reply even when folded, through acknowledgement until publication renders, including inside older open processes. At equal membership revision compare public interaction or deferred details digest before reuse.

# Evidence

- `redeven:go.mod` and `redeven:internal/ai/floret_timeline_messages_test.go` verify order.
- `redeven:internal/envapp/ui_src/src/ui/FlowerSurface.pagedSend.browser.test.tsx` counts bubbles/frame during delayed publication.
- `redeven:internal/envapp/ui_src/src/ui/FlowerSurface.readingSequence.browser.test.tsx` checks arrival orders, folds and compactions across readers.
- `redeven:internal/envapp/ui_src/src/ui/FlowerSurface.pagedInputResponse.browser.test.tsx` checks Continue, text, uniqueness and visibility across receipt orders.
