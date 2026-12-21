---
type: Runtime Contract
title: Managed Service operation progress
tags: [architecture, managed-services, operations, observability, security, ui]
lifecycle: contract
reviewed_at: "2026-11-22"
---
# Summary

Manager Reporter owns live output, Registry history. Protect secrets, queries, private paths and control bytes even on capture, storage or transport failure. Rejection permits fresh review with safe inputs. Clear secrets on close. Resolve uncertainty by request ID.

# Contract

## Reporter and persisted detail
Store only ManagedOperationProgressDetail v2. Suffix duplicate command IDs deterministically. Keep failed uninstall output and records for [recovery](service-management-recovery.md#management-recovery).

## Background ownership

Shell retains submissions, streams and settlement refresh on closure and same-owner reconnect. Fence auth/Environment changes. Bound Read-gated operation/request GETs (`private, no-store`). No output cache, POST replay, timeout inference or terminal regression.

## Service-row interaction
Key explicit disclosure by `operation_id`. Keep rejections local and observed state intact. Retain safe failure notices after dismissal/settlement. Reduced motion keeps readable completion time.

## Install admission and handoff

On install close drawer, clear filters and append request. Bind reviewed ID to operation via CreateResult before inventory. Transfer status, cancel, outcome, expansion and focus to real row. No fake ServiceView or auto-open. Reconcile missing receipts asynchronously. Recover admitted failures via lifecycle. Fence reviews/callbacks by permission generation.

## Execution panel

Verify Node/app before Host npm replacement. Only observed exit ends readiness early or warrants exit reports. Log both versions, stage, cause and errors on rollback failure. Separate availability from failure and runtime from data recovery. Copy no private URLs/raw output.

Reveal current/failed step in fixed-height panel without scrolling page. Interleave commands/output. Follow only at end. Lead failure/interruption with cause, step and target if known. Confirm recovery before reporting. Keep transcript visible. Explain disabled Open by hover, keys and touch. Reduced motion retains identity.

# Boundaries

Expose redacted observations without shell, download or raw debug access. Template hooks parse output separately from URL validation.

# Evidence

- `redeven:internal/managedwebservice/operation_progress.go` - Redaction.
- `redeven:internal/envapp/ui_src/src/ui/pages/ManagedServiceOperation.browser.test.tsx` - Transcript and disabled Open.
- `redeven:internal/envapp/ui_src/src/ui/pages/WebServicesPage.browser.test.tsx` - Responsive handoff and focus.
- `redeven:internal/envapp/ui_src/src/ui/services/managedServiceSession.test.ts` and `pages/managedServiceOperationController.test.ts` check reconnect and receipts.
