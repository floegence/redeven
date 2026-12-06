---
type: UI Contract
title: Flower timeline ordering
tags: [ui, flower, timeline, ordering]
lifecycle: contract
reviewed_at: "2026-12-06"
---
# Summary

Flower renders Floret ordered facts using stable item, TurnID and RunID identities. Captured ordinary input appears immediately; only that draft is consumed. Queued inputs stay in the dock. Canonical request-key confirmation preserves mounted rows without duplicates, and summaries never author timeline detail.

# Contract

Canonical source order comes from published Floret v7.61.0 canonical_ordinal on public items and parent events.

Cancel and Reject update the corresponding turn or tool row without a global failure card.

# Boundaries

Stable row identity and order come from Floret. A receipt can mark a submission as received. A matching user or steering item in a published page or current view, or a canonical queue entry, confirms admission. The client reconciles the scoped request key against its durable outbox as those facts arrive, including after reconnect. In the selected paged transcript, a submitted message stays visible exactly once on every frame. Its in-memory preview survives admission until the matching reading bubble mounts. A visible live row takes precedence during that handoff. Independent submissions with identical text retain their own bubbles.

The outbox, cache, transport and renderer cannot invent canonical TurnID, RunID, ordinal, queue membership or terminal state, or lower ViewVersion.

# Evidence

- `redeven:go.mod` - Source.
- `redeven:internal/ai/floret_timeline_messages_test.go` - Tests.
- `redeven:internal/envapp/ui_src/src/ui/FlowerSurface.pagedSend.browser.test.tsx` - The local main pre-push gate counts visible user bubbles on animation frames, including while the reading page is held after admission.
