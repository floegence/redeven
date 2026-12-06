---
type: Recovery Contract
title: Flower storage recovery and retired backups
tags: [ai, storage, recovery]
lifecycle: contract
reviewed_at: "2026-11-29"
---
# Summary

Flower uses one Floret Host and one SQLite history per active thread. The fixed entry and its sibling `.d` directory are one Environment storage collection. Ordinary startup and migrations do not create Flower backups. Settings exposes runtime status and diagnostics, not snapshot browsing or restore controls.

# Contract

## Retired automatic snapshots

Never list, restore or clean historical Flower snapshots. Reject an unsettled pre-baseline replacement before opening either store; leave it unchanged. No startup conversion or fallback to the old layout.

The pinned Floret v7.156.6 opens physical catalog format 16 with format-11 members. This physical version is not a logical-format marker. The published offline operator converts stopped layouts 6–15; single-file stores are a separate source. Keep a complete backup including settings. Convert and verify an independent snapshot offline. Under exclusive admission replace the whole collection, verify a selected thread through the public Host, then start Desktop. For rollback preserve intervening writes separately and restore the matching binary and complete backup together.

[Published reading](../ui/flower-thread-selection.md#continuous-history-and-concurrent-activity) owns node pages, body identities and disclosure. `ObserveReading` couples opening and subscription watermark (zero is valid on cold open); the [read receipt](../ui/flower-read-state.md) uses activity revision, not this watermark.

## Durable recovery and diagnostics

Capture `ai/floret_threads.sqlite` and sibling `.d`, product authorization, receipts and managed media as a quiescent Environment collection. Never copy a running SQLite main file. Failed generation close fences recovery. Only Floret verifies its routes, member identities and domain; missing members cannot be replaced by guessing.

Settings offers actual runtime status, safe retry/stop, sanitized diagnostics and explicit orphan ownership review. Omit conversations, credentials, DB contents and uploads. No generic deletion; cleanup cannot target live history, uploads, receipts, extension config or opaque stores.

# Boundaries

Redeven owns Environment backup scope and diagnostics; Floret owns its formats and migrations. Filesystem statistics, inspections and single-thread exports cannot certify a recoverable Environment backup.

# Evidence

- `redeven:internal/ai/storage_layout.go` and `storage_layout_test.go` - Read-only path admission and rejection of unsettled replacements.
- `redeven:internal/codeapp/appserver/ai_storage_maintenance_test.go` - Retired endpoints reject access.
- `redeven:internal/envapp/ui_src/src/ui/pages/settings/AIReadinessSettingsSection.tsx` - Runtime diagnostic surface.
