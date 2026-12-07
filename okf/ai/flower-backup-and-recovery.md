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

Leave historical snapshots and unsettled pre-baseline replacements untouched. Reject the latter before opening either store. Startup never lists or restores snapshots, converts layouts or falls back.

Floret v7.157.1 opens physical catalog 16 and member 11. Logical versions are independent. The published offline operator converts stopped formats 6–15. Single-file sources need separate conversion. Back up settings and the complete collection. Convert and verify an independent snapshot offline. Replace the collection under exclusive admission, check a thread through the public Host, then start Desktop. For rollback save intervening writes separately and restore the matching binary and full backup.

[Published reading](../ui/flower-thread-selection.md#continuous-history-and-concurrent-activity) owns pages, bodies and disclosure. `ObserveReading` binds opening to the subscription watermark (possibly zero). [Receipts](../ui/flower-read-state.md) use activity revision.

## Durable recovery and diagnostics

Quiesce the Environment before copying `ai/floret_threads.sqlite`, sibling `.d`, authorization, receipts and managed media. A failed generation close fences recovery. Floret verifies routes, member identities and domain. Preserve missing-member errors.

Settings offers runtime status, safe retry/stop, sanitized diagnostics and orphan ownership review. Exclude conversations, credentials, DB contents and uploads. Cleanup excludes live history, uploads, receipts, extension config and opaque stores.

# Boundaries

Redeven owns Environment backup scope and diagnostics. Floret owns formats and migrations. Filesystem statistics, inspection and thread exports cannot certify recovery.

# Evidence

- `redeven:internal/ai/storage_layout.go` and `storage_layout_test.go` - Read-only path admission and rejection of unsettled replacements.
- `redeven:internal/codeapp/appserver/ai_storage_maintenance_test.go` - Retired endpoints reject access.
- `redeven:internal/envapp/ui_src/src/ui/pages/settings/AIReadinessSettingsSection.tsx` - Runtime diagnostic surface.
