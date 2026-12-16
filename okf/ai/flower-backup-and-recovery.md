---
type: Recovery Contract
title: Flower storage recovery and retired backups
tags: [ai, storage, recovery]
lifecycle: contract
reviewed_at: "2026-12-06"
---
# Summary

Flower uses one Floret Host and one SQLite history per active thread. The fixed entry and its sibling `.d` directory are one Environment storage collection. Ordinary startup and migrations do not create Flower backups. Settings exposes runtime status and diagnostics, not snapshot browsing or restore controls.

# Contract

## Retired automatic snapshots

Leave old snapshots and unsettled replacements untouched. Reject unsettled replacements before opening stores. Never browse, restore, convert or fall back at startup.

Floret v7.159.0 opens physical catalog 16/member 11 independently of logical versions. Back up settings and collection. Convert stopped formats 6–15 on separate copies via offline operator. Handle single-file sources separately. Verify, replace exclusively and read via public Host before Desktop starts. Rollback saves intervening writes then restores matching binary and full backup.

[ObserveReading](../ui/flower-thread-selection.md#continuous-history-and-concurrent-activity) binds opening to subscription watermark (including zero). [Receipts](../ui/flower-read-state.md) use activity revision.

## Durable recovery and diagnostics

Quiesce Environment before copying `ai/floret_threads.sqlite`, sibling `.d`, authorization, receipts and managed media. Close failures fence recovery. Floret verifies routes, members and domain. Surface missing members.

Offer status, safe retry/stop, orphan review and diagnostics excluding chats, credentials, DB contents and uploads. Preserve history, uploads, receipts, extension config and opaque stores during cleanup.

# Boundaries

Redeven scopes backups. Floret owns formats and migrations. Stats, inspection and exports cannot certify recovery.

# Evidence

- `redeven:internal/ai/storage_layout.go` and `storage_layout_test.go` - Read-only path admission and rejection of unsettled replacements.
- `redeven:internal/codeapp/appserver/ai_storage_maintenance_test.go` - Retired endpoints reject access.
- `redeven:internal/envapp/ui_src/src/ui/pages/settings/AIReadinessSettingsSection.tsx` - Runtime diagnostic surface.
