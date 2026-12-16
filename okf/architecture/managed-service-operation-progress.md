---
type: Runtime Contract
title: Managed Service operation progress
tags: [architecture, managed-services, operations, observability, security, ui]
lifecycle: contract
reviewed_at: "2026-11-22"
---
# Summary

Manager Reporter owns live output, Registry owns history. Protect secrets, queries, private paths and control bytes even on capture, storage or transport failure. Rejection permits fresh review with non-secret inputs. Clear secrets on drawer close. Resolve uncertainty by request ID.

# Contract

## Reporter and persisted detail
Only ManagedOperationProgressDetail v2 stores detail. Suffix duplicate command IDs deterministically. Retain failed uninstall output and records for [reviewed recovery](service-management-recovery.md#management-recovery).

## Background ownership

Shell retains submissions, streams and settlement refresh across view closure and same-owner reconnect. Fence late results on Environment/auth change. Use bounded operation/request GET with Read and `private, no-store`. Never cache output, replay POST, infer timeout failure or regress terminal state.

## Service-row interaction
Key explicit status disclosure by `operation_id`. Keep rejected submissions local without changing observed state. Retain safe failure notices through dismissal and settlement. Reduced motion keeps readable completion time.

## Install admission and handoff

On final install close the submitting drawer, clear filters and append a request row. Bind reviewed ID to actual operation via CreateResult before inventory, retaining status, cancel and outcome. Transfer expansion and owned focus to the real row. Never fabricate ServiceView or auto-open. Reconcile missing receipts in background. Accepted failures follow lifecycle recovery. Fence reviews and drawer callbacks by permission generation.

## Execution panel

Prepare verified Node/app before replacing Host npm runtime. Only observed exit ends readiness early or warrants exit reporting. On rollback failure record both versions, stage, cause and errors. Distinguish availability from attempt failure and runtime restoration from data rollback. Omit private URLs/raw output from copied diagnostics.

Reveal current/failed step in a fixed-height panel without page scroll. Interleave commands/output, following only at end. Lead failures/interruptions with cause, step and known target. Confirm restoration before reporting it. Keep transcript visible and explain disabled Open by hover, keyboard and touch. Reduced motion preserves identity.

# Boundaries

Expose redacted observations only, never shell, download or raw debug access. Template hooks parse output. URL validation stays separate.

# Evidence

- `redeven:internal/managedwebservice/operation_progress.go` - Redacted detail owner.
- `redeven:internal/envapp/ui_src/src/ui/pages/ManagedServiceOperation.browser.test.tsx` - Transcript, scroll, disabled Open, step, themes/locales and reduced motion.

- `redeven:internal/envapp/ui_src/src/ui/pages/WebServicesPage.browser.test.tsx` - Delayed handoff, focus and expansion across sizes, themes, locales and reduced motion.

- `redeven:internal/envapp/ui_src/src/ui/services/managedServiceSession.test.ts` and `pages/managedServiceOperationController.test.ts`: reconnect, exact receipt recovery and session retirement.
