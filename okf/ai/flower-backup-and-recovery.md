---
type: Recovery Contract
title: Redi storage recovery and retired backups
tags: [ai, storage, recovery]
lifecycle: contract
reviewed_at: "2026-12-06"
---
# Summary

Redi uses one Floret Host and one SQLite history per active thread. Treat the fixed entry and sibling `.d` as one Environment collection. Startup and migrations create no Redi backups. Settings shows Runtime status and diagnostics without snapshot browsing or restore controls.

# Contract

## Retired automatic snapshots

Reject unsettled replacements before opening stores. Leave snapshots untouched. No startup browsing, restore, conversion or fallback.

Floret v7.159.0 opens physical catalog 16/member 11 independently of logical versions. Convert stopped formats 6–15 on offline copies. Handle single files separately. Verify, replace exclusively and read via public Host before Desktop starts. Save newer writes before restoring matching binary and full backup.

[ObserveReading](../ui/flower-thread-selection.md#continuous-history-and-concurrent-activity) opens at subscription watermark, including zero. [Receipts](../ui/flower-read-state.md) use activity revision.

## Durable recovery and diagnostics

Quiesce Environment before copying settings, `ai/floret_threads.sqlite`, `.d`, authorization, receipts and managed media. Close failures block recovery. Floret checks routes, members and domain. Report missing members.

Offer status, safe retry/stop, orphan review and diagnostics excluding chats, credentials, DB contents and uploads. Preserve history, uploads, receipts, extension config and opaque stores during cleanup.

# Boundaries

Redeven scopes backups. Floret owns formats and migrations. Stats, inspection and exports cannot certify recovery.

# Evidence

- `redeven:internal/ai/storage_layout.go` and `storage_layout_test.go` - Read-only admission.
- `redeven:internal/codeapp/appserver/ai_storage_maintenance_test.go` - Retired endpoints.
- `redeven:internal/envapp/ui_src/src/ui/pages/settings/AIReadinessSettingsSection.tsx` - Diagnostics.
