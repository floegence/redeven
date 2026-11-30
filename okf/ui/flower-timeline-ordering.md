---
type: UI Contract
title: Flower timeline ordering
tags: [ui, flower, timeline, ordering]
lifecycle: contract
reviewed_at: "2026-11-29"
---
# Summary

Flower renders Floret ordered facts using stable item, TurnID and RunID identities. Captured ordinary input appears immediately; only that draft is consumed. Queued inputs stay in the dock. Canonical request-key confirmation preserves mounted rows without duplicates, and summaries never author timeline detail.

# Contract

Canonical source order comes from published Floret v7.61.0 canonical_ordinal on public items and parent events.

Cancel and Reject update the corresponding turn or tool row without a global failure card.

# Boundaries

Stable row identity and order come from Floret. A receipt can mark a submission as received. A matching user or steering item in the published root page (bundled or separately fetched), a matching current item, or a canonical queue entry confirms admission. The client reconciles the scoped request key against its durable outbox as those facts arrive, including after reconnect. The conversation shows one bubble per submission. Distinct submissions with identical text keep their own rows. Reconciliation uses already loaded facts and requires no extra reads.

The outbox, cache, transport and renderer cannot invent canonical TurnID, RunID, ordinal, queue membership or terminal state, or lower ViewVersion.

# Evidence

- `redeven:go.mod` - Source.
- `redeven:internal/ai/floret_timeline_messages_test.go` - Tests.
- `redeven:internal/envapp/ui_src/src/ui/FlowerSurface.pagedSend.browser.test.tsx` - Checks visible bubble identity through sending, acknowledgement, publication and reconnection.
