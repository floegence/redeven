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

Use Floret's `canonical_ordinal` on public items and parent events (v7.61.0+).

Reading pages own the positions of committed tools and compaction dividers. The shared timeline updates each divider in place. Each host supplies its authorized actions. Append [new tool calls](flower-tool-sequences.md#progressive-completion) and their following drafts only when the observation, root and process tail agree on the journal leaf. Keep existing rows responsive during a refresh. If a write crosses sibling reads, discard mixed pages and reread together at the witnessed leaf without polling.

Show Cancel and Reject on the affected turn or tool row.

# Boundaries

Receipts mark delivery. Matching user, steering or queue facts confirm admission. On publication or reconnect reconcile the scoped request key with the outbox. Keep one visible bubble per submission on every frame, including identical texts. Prefer the visible live row, otherwise retain the admitted preview until the matching reading bubble mounts.

A submitted message shows a small spinner until a receipt or canonical admission confirms delivery. The ring stays still for reduced motion. An admitted steering message shows a clock on its original bubble until Floret applies or cancels it. Application clears the clock. Cancellation displays the recorded reason. Across retries, a changed details digest invalidates a hydrated status even at the same revision.

Floret owns turn/run IDs, ordinals, queue membership and terminal state. Clients preserve monotonic ViewVersion.

On follow-up submission show one answer in the selected transcript, keyed by thread and interaction ID. Secret answers display only their redaction marker. Reconcile lost receipts by reading. Place the preview immediately after its turn's published process and before the final reply, even when folded. Keep it across acknowledgement until the published bubble renders, including inside an older open process. At equal membership revision compare the public interaction or deferred details digest before reusing the row.

# Evidence

- `redeven:go.mod` and `redeven:internal/ai/floret_timeline_messages_test.go` pin and exercise source order.
- `redeven:internal/envapp/ui_src/src/ui/FlowerSurface.pagedSend.browser.test.tsx` counts visible bubbles per frame during delayed publication.
- `redeven:internal/envapp/ui_src/src/ui/FlowerSurface.readingSequence.browser.test.tsx` checks both arrival orders, folded membership and compaction transitions across readers.
- `redeven:internal/envapp/ui_src/src/ui/FlowerSurface.pagedInputResponse.browser.test.tsx` checks Continue, answer text, unique rows and viewport intersection across receipt orderings.
