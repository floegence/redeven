---
type: Runtime Contract
title: Managed Service operation progress
tags: [architecture, managed-services, operations, observability, security, ui]
lifecycle: contract
reviewed_at: "2026-11-22"
---
# Summary

Manager Reporter owns live output; Registry owns history. Capture/storage/transport failures must not expose secrets, queries, private paths or control bytes. Explicit rejection offers fresh review with non-secret inputs; secrets clear with the drawer. Ambiguous transport outcomes offer read-only request-ID receipt lookup, never blind POST replay.

# Contract

## Reporter and persisted detail
ManagedOperationProgressDetail schema v2 alone owns detail. Duplicate command IDs get deterministic suffixes. Failed uninstall retains records/output for [reviewed recovery](service-management-recovery.md#management-recovery).

## Background ownership

Shell owns submissions, streams and settlement refresh; views may close without cancelling. Same-owner reconnect retains state. Retire late results on Environment/auth change. Recover through bounded read-only operation/request lookup, never POST replay, fabricated timeout failure or terminal regression. Private GET requires Read and `private, no-store`; do not persist output in renderer caches.

## Service-row interaction
Page state keys disclosure by operation_id, never component/service-object identity. Rejected submissions retain local safe failure without backend operation or observed-state change. Compact status opens explicitly; failure labels/notices survive settlement and dismissal. Reduced motion removes animation, not readable completion hold.

## Install admission and handoff

Final install closes the submitting drawer and clears filters. Append a request-owned presentation row, never a fabricated/cached ServiceView. Raw CreateResult binds reviewed service ID to actual operation before inventory arrives; keep status, cancel and outcome available. Transfer expansion and, only if owned, focus to the real row. No automatic window/drawer opening. A missing receipt is uncertain, not rejection: reconcile by request in background. Accepted failures use lifecycle recovery. Fence new reviews by permission generation; old callbacks cannot close replacement drawers.

## Execution panel

Prepare verified Node/application before replacing old Host npm runtime. Observed early exit ends readiness wait. Record requested/previous versions, stage, cause and both errors on failed rollback; report exit only if observed. Distinguish service availability from failed attempt and runtime restoration from data rollback. Copy diagnostics without private URLs/raw output.

Fixed-height live panel reveals current/failed step without moving the page. Keep commands/output interleaved in one transcript; follow only at the end. Failure/interruption leads with cause, step and known target; mark restoration successful only on confirmation. Keep output readable below result and disabled Open explainable by hover/keyboard/touch. Reduced motion preserves identity without animation.

# Boundaries

Operation output is observability data, not a terminal, shell, downloadable transcript, or raw debug channel. Renderer cannot request an unredacted variant. Template hooks parse it, and the generic URL validator keeps their result outside this progress document.

# Evidence

- `redeven:internal/managedwebservice/operation_progress.go` - Redacted detail owner.
- `redeven:internal/envapp/ui_src/src/ui/pages/ManagedServiceOperation.browser.test.tsx` - Bounded transcript, retained reading, disabled Open, current step, themes/locales and reduced motion.

- `redeven:internal/envapp/ui_src/src/ui/pages/WebServicesPage.browser.test.tsx` - Real drawer install handoff, delayed receipt/list, focus and expansion continuity across wide/narrow light/dark locales and reduced motion.

- `redeven:internal/envapp/ui_src/src/ui/services/managedServiceSession.test.ts` and `pages/managedServiceOperationController.test.ts`: reconnect, exact receipt recovery and session retirement.
