---
type: Recovery Contract
title: Flower storage recovery and retired backups
tags: [ai, storage, recovery]
lifecycle: contract
reviewed_at: "2026-11-27"
---
# Summary

Flower uses one Floret Host and one SQLite history per active thread. The fixed entry and its sibling `.d` directory are one Environment storage collection. Ordinary startup and migrations do not create Flower backups. Settings exposes runtime status and diagnostics, not snapshot browsing or restore controls.

# Contract

## Retired automatic snapshots
The product neither lists, restores nor cleans historical Flower snapshots. It rejects an unsettled pre-baseline replacement before opening either store and does not execute, delete or reinterpret that operation. Pre-baseline data conversion is an explicit offline maintenance task; the running service never reads or writes through the old layout.

The active baseline requires Floret format 7 with format-2 thread members. For a stopped format-6 installation, retain a complete sealed backup, convert an independent snapshot with the upstream offline tool, verify all members, then replace the complete collection under exclusive admission. Reopen the chosen thread through the public Host before starting Desktop. Rollback requires the matching prior application and the entire old collection; it cannot retain writes made after replacement.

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
