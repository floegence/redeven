---
type: Storage Contract
title: Redi storage ownership and migrations
tags: [ai, storage, sqlite, migrations, floret]
lifecycle: contract
reviewed_at: "2026-12-18"
---
# Summary

Floret owns canonical Agent formats; Redeven owns product facts and uploads. Unknown, future, drifted or invalid state blocks Redi without resetting data or disabling the core Runtime. Floret owns bounded startup recognition and background per-thread migration.

# Contract

## Storage owners

Use published Floret (`go.mod`, `GOWORK=off`). v7.112.0 owns segments, hashes, indexes, refs and quotas (64 MiB/source, 1 GiB/backend logical text). Keep incomplete committed prefixes on overflow. No unrelated eviction, TTL or reclamation by folding/compaction. Fork shares immutable watermarks until last release. Preserve inline reads and the schema-38/logical-13 fingerprint across 38→39/logical 13→14.

Publish verified closures atomically before retiring sources. Use public preparation/status/media. Reserve v2–v5 IDs by resumable scan before create. Segmented stores admit immediately. v7.87.0 retains metadata, batches changed locators, bounds manifest cache and defers hidden Activity preparation until disclosure, possibly for the whole Activity.

Both hosts freeze Stop (`turn_id`, `run_id`, `client_request_id`) over HTTP/RPC. Stale targets conflict. Legacy clients may omit all three. Resync unknown results before exact-key/target retry. `CancelAck` acknowledges only. Floret handles settlement, shutdown, partial output and next context. Preserve queue. [Send now](../ui/flower-turn-launcher.md#submission) acts separately. Failed read-state lookup permits Runtime construction without synthesizing rows.

See [Agent Plugins](flower-agent-plugins.md) for registry, package and SecretsStore versions.

22→23 adds checked `composer_predictions` to [preferences](../ui/flower-conversation-preferences.md). Zero encoded both default and opt-out. 23→24 enables all once, revising changed rows only. Preserve model, directory, reasoning and later opt-outs. Suggestions and attempts stay transient.

## Thread directories

17→18 records ownership roots. 18→19 adds singleton workspace ownership, preserving thread/upload keys. Before readiness bind the settings partition transactionally to persistent Runtime identity. Reject tuple mismatch on reopen. No Cloud grants or namespace adoption. Keep ephemeral storage in memory. [Side migrations](flower-thread-fork-coordination.md#parent-scoped-membership)

[Working files](flower-task-files.md) defines scratch and cwd migrations 14→15→16.

## Execution configuration

11→12 retains bounded provider/model/RunOptions for continuation. 21→22 admits `workspace` and 24→25 `auto_approval` without changing historical authority or frozen config. Floret owns host work, results, notices and unknowns. Closing a Cloud data channel stops its command PTY groups. The [shared shell](terminal-tool-runtime.md) belongs to the Runtime terminal catalog.

## Readonly checks and owner transactions

With Runtime stopped, `redeven env redi-scopes --state-root PATH` locks and verifies v17+ settings without upgrade. Report persistent Runtime and settings/root candidate counts (including dedicated threads) per original endpoint/namespace. Reject missing/unsupported stores.

Runtime owns ordinary roots across direct, Gateway and approved Cloud routes. Verify channel, generation, issuer, identity key and read grant. Create/continue need RWX. Preserve historical Cloud, automation, plugin and canvas scopes without linking identities. Writable lists/details/live summaries show stored/effective directories. Read-only hides paths, pending inputs, approvals and live tool previews.

Keep settings/files in the local partition. Record submitting user, endpoint and channel per turn. Restore only under that live channel and current grants. Recheck each model/tool admission. Channel loss cancels ordinary workspace access. A live shared shell may retain model and terminal access only for its submitting turn. Caller and host cancellation always apply. Never persist or transfer leases. Scope cursors/observers to viewer channel. Committed attachments need canonical membership and retained thread ref. Fork retains authorized refs before settings. Keep staging and capabilities private.

`sqliteutil` owns WAL-aware readonly preflight, integrity and complete product/read-state snapshots. No creation/migration on inspection or full snapshot on ordinary migration. [Recovery](flower-backup-and-recovery.md) owns replacement/retired backups.

## Frozen historical queue conversion

Migration-only `pendinginputlegacy` decodes session/options/context/defaults/resources and limits. 4→5 imports pending input idempotently via public API, records product authority and drops old tables transactionally. Track owner versions/canonical records, not a build journal.

## Resource and authorization retention

Retain canonical claims through nested Fork and restored input. After activation page complete settings descriptors and promote eligible admitted input. Failed recovery blocks only cleanup. Media collection needs idle and global inventory/write gate. Drain bounded keyset maintenance and compaction with generation. Reclaim execution authority only from available canonical scheduling facts (current turn, activity, last outcome, queued keys), without cold activation or body reads.

# Boundaries

Floret alone owns canonical history, execution, queues and their migrations. Historical bytes grant no current authority.

# Evidence

- `redeven:internal/ai/threadstore/schema.go` - Source.
- `redeven:internal/ai/flower_precise_stop_integration_test.go` - Real HTTP/SSE, restart, next provider input, delayed stop and replay.
- `redeven:internal/ai/flower_graceful_stop_integration_test.go` - Confirmed process exit and retained terminal output.
- `redeven:internal/envapp/ui_src/src/ui/FlowerSurface.decisionSurface.browser.test.tsx` - Frozen target, stable retries, rollover and unchanged presentation.
