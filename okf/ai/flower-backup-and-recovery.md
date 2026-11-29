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
The product neither lists, restores nor cleans historical Flower snapshots. It rejects an unsettled pre-baseline replacement before opening either store and does not execute, delete or reinterpret that operation. Pre-baseline data conversion is an explicit offline maintenance task; the running service never reads or writes through the old layout.

The active baseline requires Floret format 12 with format-7 thread members. For stopped formats 6 through 11, retain a complete backup of the catalog, members and Redeven settings. Convert an independent snapshot with the published Floret offline operator for the source format. Verify the members, replace the complete collection under exclusive admission and reopen the chosen thread through the public Host before starting Desktop. Restore the matching application and complete backup together for rollback. Preserve subsequent writes separately before rollback.

Floret publishes the reading header and the order, parent and summary of each reading node as the thread changes. `ObserveReading` supplies the root page and the subscription watermark together. Redeven sends up to 40 root nodes within a 64 KiB encoded page. A cold thread can have watermark zero. Reading an older root page uses its generation and neighbor cursor. Expanding a process or tool sequence reads children from the selected parent. Reading a tool body or long message requires its own source identity. Each surface owns its scroll anchor and disclosure choices. The global read receipt follows its separate activity revision.

No cleanup targets live conversations, uploads, read state, extension configuration, or opaque upstream stores. Filesystem statistics do not certify backups.

## Durable recovery and diagnostics
Capture or restore the complete quiescent Environment collection, including both `ai/floret_threads.sqlite` and `ai/floret_threads.sqlite.d`, product authorization, read state and managed media. Do not copy a running SQLite main file as a backup. A failed generation close fences recovery. Only Floret verifies its opaque routes, member identities and domain state. Redeven must not guess a replacement thread when a member is missing.

The diagnostic settings category retains actual runtime status, safe retry/stop, sanitized diagnostics and explicit orphan ownership review. Diagnostics omit conversations, credentials, database contents and uploads. There is no generic deletion API or backup-success claim.

# Boundaries

Redeven owns the Environment storage boundary and sanitized diagnostics. Floret owns its opaque files and migrations starting at the per-thread baseline. An inspection, filesystem statistic or single exported thread does not certify a recoverable Environment backup.

# Evidence

- `redeven:internal/ai/storage_layout.go` and `storage_layout_test.go` - Read-only path admission and rejection of unsettled replacements.
- `redeven:internal/codeapp/appserver/ai_storage_maintenance_test.go` - Retired endpoints reject access.
- `redeven:internal/envapp/ui_src/src/ui/pages/settings/AIReadinessSettingsSection.tsx` - Runtime diagnostic surface.
