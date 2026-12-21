---
type: Storage Contract
title: Redi storage ownership and migrations
tags: [ai, storage, sqlite, migrations, floret]
lifecycle: contract
reviewed_at: "2026-12-21"
---
# Summary

Floret owns canonical Agent formats, bounded startup recognition and background per-thread migrations. Redeven owns product facts and uploads. Unknown, future, drifted or invalid state blocks Redi without resetting data or disabling the core Runtime.

# Contract

## Storage owners

Published Floret (`go.mod`, `GOWORK=off`) v7.112.0 owns segments, hashes, indexes, refs and logical text quotas (64 MiB/source, 1 GiB/backend). Keep overflow prefixes. No unrelated eviction, TTL or reclamation by folding/compaction. Fork shares immutable watermarks until last release. Keep inline reads and schema-38/logical-13 fingerprint across 38→39/logical 13→14.

Publish verified closures atomically before retiring sources. Use public preparation/status/media. Reserve v2–v5 IDs by resumable scan before create. Segmented stores admit immediately. v7.87.0 retains metadata, batches changed locators, bounds manifest cache and defers hidden Activity until disclosure.

Freeze Stop (`turn_id`, `run_id`, `client_request_id`) over HTTP/RPC. Reject stale targets. Legacy clients may omit all three. Resync unknowns before exact retry. `CancelAck` only acknowledges. Floret settles, handles shutdown and retains partial output, next context and queue. [Send now](../ui/flower-turn-launcher.md#submission) stays separate. Failed read-state lookup permits startup without synthetic rows.

[Agent Plugins](flower-agent-plugins.md) tracks registry, package and SecretsStore versions.

22→23 adds checked `composer_predictions` to [preferences](../ui/flower-conversation-preferences.md). Zero meant default or opt-out. 23→24 enables all once, revising changed rows only. Preserve model, directory, reasoning and later opt-outs. Suggestions/attempts remain transient.

## Thread directories

[Working files](flower-task-files.md) covers 14→15→16 scratch/cwd. 17→18 records roots. 18→19 adds singleton workspace ownership without changing thread/upload keys. Before readiness bind settings transactionally to persistent Runtime identity. Reject tuple mismatch on reopen. No Cloud grants or namespace adoption. Keep ephemeral storage in memory. See [side migrations](flower-thread-fork-coordination.md#parent-scoped-membership).

## Execution configuration

11→12 retains bounded provider/model/RunOptions for continuation. 21→22 admits `workspace`, 24→25 `auto_approval`. Preserve historical authority and frozen config. Floret owns host work, results, notices and unknowns. Command PTY groups follow their workspace lifetime. For admitted Cloud turns this ends with turn access, independently of viewers. Runtime owns [shared shells](terminal-tool-runtime.md).

[Execution authority](../../internal/ai/execution_authority.go) records identity and configuration. Bind the authenticated Env App session in memory to the exact command for interactive sends, edits, queue actions, goal submission, compaction, Retry and Resume. [Floret](../../internal/ai/floret_bootstrap.go) supplies canonical input. Within a turn, answers and steering retain the original live lease. After restart, an explicit answer or steering command requires matching ownership to supply a fresh session. A shared local channel alone cannot identify a browser login. Preserve Cloud binding checks and delegated execution boundaries.

Discard live state on settlement, cancellation, deletion and shutdown. Recheck current permission at every tool boundary. Preserve only existing same-turn shell grants across input waits. Resume never transfers the stopped turn’s terminal. Retry without sharing excludes FloeTerm while retaining independently authorized tools. [Provider regressions](../../internal/ai/interactive_execution_test.go) inspect actual declarations.

## Readonly checks and owner transactions

Stop Runtime. `redeven env redi-scopes --state-root PATH` locks and verifies v17+ without upgrade. Report persistent Runtime and settings/root counts including dedicated threads by original endpoint/namespace. Reject missing/unsupported stores.

Runtime owns ordinary roots on direct, Gateway and approved Cloud routes. Verify channel, generation, issuer, identity key and read grant. Require RWX to create/continue. Preserve historical Cloud, automation, plugin and canvas scopes without linking identities. Writable lists/details/live summaries show stored/effective directories. Hide paths, pending inputs, approvals and live tool previews from read-only users.

Keep settings/files in the local partition. Record submitting user, endpoint and channel per turn. Recheck model and tool admission under current grants. A [Cloud turn](terminal-tool-runtime.md#shared-interactive-shells) may outlive its data channel. No viewer, PTY count or durable receipt grants execution. Preserve caller and host cancellation. Never transfer grants to a successor. Scope cursors/observers to viewer channel. Committed attachments need canonical membership and retained thread ref. Fork retains authorized refs before settings. Keep staging and capabilities private.

`sqliteutil` owns WAL-aware readonly preflight, integrity and complete product/read-state snapshots. Inspection never creates/migrates. Ordinary migration skips full snapshots. [Recovery](flower-backup-and-recovery.md) owns replacement/retired backups.

## Frozen historical queue conversion

4→5 uses migration-only `pendinginputlegacy` for session/options/context/defaults/resources and limits. Import pending input idempotently via public API. Record authority and drop old tables transactionally. Track owner versions and canonical records only.

## Resource and authorization retention

Retain claims through nested Fork and restored input. After activation page full settings descriptors and promote eligible admissions. Failed recovery blocks only cleanup. Collect media when idle under global inventory/write gate. Drain bounded keyset maintenance/compaction with generation. Reclaim authority only from canonical scheduling facts (turn, activity, last outcome, queued keys) without cold activation or body reads.

# Boundaries

Floret alone owns canonical history, execution, queues and their migrations. Historical bytes grant no current authority.

# Evidence

- `redeven:internal/ai/threadstore/schema.go` - Schema.
- `redeven:internal/ai/flower_precise_stop_integration_test.go` - HTTP/SSE, restart, next input and delayed/replayed Stop.
- `redeven:internal/ai/flower_graceful_stop_integration_test.go` - Exit and retained output.
- `redeven:internal/envapp/ui_src/src/ui/FlowerSurface.decisionSurface.browser.test.tsx` - Targets, retries and rollover.
