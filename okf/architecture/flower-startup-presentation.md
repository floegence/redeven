---
type: Interaction Contract
title: Flower startup and recovery presentation
tags: [flower, startup, readiness, recovery, ui]
lifecycle: contract
reviewed_at: "2026-11-29"
---
# Summary

Both carriers project one readiness owner and typed Stop/Retry, retaining drafts/navigation. Close failure needs restart; contradictory facts are nonretryable. Activity, Workbench and Settings share readiness. After Runtime readiness, retain Flower loading until the first authoritative list page or selected detail is applied. Confirmed empty lists admit; empty partial-ready envelopes do not. Remaining pages load progressively. Embedded conversations wait only for their own detail.

# Contract

Before admission hide stale content, composer and suggestions. Start the first readiness read when the current protocol session confirms access. Replacing or relocking the session cancels its reads and discards late results. Slow authorized reads stay loading until response or cancellation. A failed request offers a read-only status check. Access failures show session guidance. Only a validated Runtime snapshot can authorize a preparation retry or report a storage failure.

Collapsed companion shows preparation/failure or initial list/detail loading in one status control. On desktop the [header island](../ui/flower-activity-companion.md#desktop-header-island) remains in the titlebar even in Terminal. Click/keyboard opens details, never automatic retry, Stop or expansion. Keep close and explicit recovery accessible.

After admission retain transcript, drafts, navigation and selection on refresh/reconnect. [Message continuity](../ui/flower-live-timeline.md) owns live growth; body locators never restart initial loading. Historical preparation preserves operational generation; thread-local failure leaves New chat/navigation available. Only oldest snapshot stores may wait for identity scan before admission. Unconfirmed, failed or revoked permissions block writes; show progress totals only when known.

# Boundaries

Readiness is process-local availability, never Agent lifecycle. [Generation ownership](ai-readiness-lifecycle.md) and [complete-set recovery](../ai/flower-backup-and-recovery.md) remain authoritative.

# Evidence

- [Companion readiness browser tests](../../internal/envapp/ui_src/src/ui/FlowerSurface.companionReadiness.browser.test.tsx) cover real companion geometry across both startup boundaries, explicit recovery, keyboard operation, localization, reduced motion and forced colors.

- `redeven:desktop/src/welcome/flower/DesktopFlowerRuntimeBoundary.client.test.tsx:1` - Tests.
