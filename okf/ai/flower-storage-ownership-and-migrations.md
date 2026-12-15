---
type: Storage Contract
title: Flower storage ownership and migrations
tags: [ai, storage, sqlite, migrations, floret]
lifecycle: contract
reviewed_at: "2026-12-14"
---
# Summary

Floret owns canonical Agent formats; Redeven owns product facts and uploads. Unknown, future, drifted or invalid state blocks Flower without resetting data or disabling the core Runtime. Floret owns bounded startup recognition and background per-thread migration.

# Contract

## Storage owners

Pin published Floret via `go.mod`, `GOWORK=off`. v7.112.0 owns segmented bodies, hashes, indexes, refs and quotas (64 MiB/source, 1 GiB/backend logical text). On quota failure keep committed prefix marked incomplete; no unrelated eviction, implicit TTL or deletion by folding/compaction. Fork shares immutable watermark; last owner reclaims. Preserve inline readers and released schema-38/logical-13 fingerprint across 38→39/logical 13→14. No Redeven body DB, index or lifecycle ledger.

Publish verified dependency closures atomically before retiring sources. v2–v5 reserve historical IDs by resumable scan before create; segmented stores admit immediately. Use public preparation/status/media only. v7.87.0 retains metadata, avoids hidden startup Activity preparation, batches locator writes, skips same-value upserts and bounds manifest cache. First disclosure may prepare the whole selected Activity.

Stop freezes displayed `turn_id`, `run_id`, `client_request_id` across both hosts, HTTP and RPC. After unknown outcome resync and retry exact target/key only. Stale conflicts; legacy may omit all targets together. Use `CancelAck`, not full conversation. ACK is not settlement. Floret owns cancel/shutdown, partial output and next context; never infer from processes or history. Stop preserves queue. [Send now](../ui/flower-turn-launcher.md#submission) is separate. Read-state failure neither blocks Runtime construction nor invents a row.

[Agent Plugins](flower-agent-plugins.md) own product schema-1 registry/snapshots/installs and schema-4 SecretsStore refs, not history.

Product schema 22→23 adds a checked `composer_predictions` flag to [personal preferences](../ui/flower-conversation-preferences.md). Version 23 stored both the original default and an explicit opt-out as zero. Migration 23→24 switches the default to on and enables all existing owners once, advancing only changed revisions. Model, directory and reasoning stay intact. Subsequent opt-outs persist. The generated suggestion and attempt history stay transient.

## Thread directories

17→18 records ownership roots; 18→19 adds singleton workspace owner without rekeying threads/uploads. Before durable readiness, transactionally bind settings partition to configured persistent Runtime identity; reopen verifies tuple. Foreign Runtime/partition fails closed. Binding neither grants Cloud access nor claims old namespaces. Ephemeral storage is separate and in memory. [Side membership migrations](flower-thread-fork-coordination.md#parent-scoped-membership)

14→15 removes per-command directory mode. 15→16 binds selected cwd for new ordinary threads only. Preserve existing directory/options. [Working files](flower-task-files.md) owns scratch; no Floret change.

## Execution configuration

11→12 records bounded provider/model/RunOptions for continuation authority. No invented historical config. Floret owns host work, results, notices and unknown recovery. Shared-workspace terminals retain the originating Cloud session lifetime: close stops and settles its process group, not other local sessions' processes.

## Readonly checks and owner transactions

On stopped Runtime, `redeven env flower-scopes --state-root PATH` locks and verifies supported v17+ settings without upgrade. Report configured persistent Runtime and per-original-endpoint/namespace counts of settings and root candidates (including dedicated threads). Missing/unsupported stores fail.

Ordinary workspace roots belong to Runtime, independent of direct/Gateway/current approved Cloud route. Check effective read; creation/continuation also need write and execute. Verify live channel, generation, issuer and identity key. Retain historical Cloud, automation, plugin and canvas scopes. No personal identity linking. Writable lists/details/live summaries retain stored and effective directories. Read-only projections omit paths, pending inputs, approvals and live tool previews.

Use local catalog partition for workspace settings/files. Preserve submitting user, endpoint and channel per turn. Restore only with matching live channel and current authority. Check authority at each model/tool admission; cancel in-flight admission with exact Cloud session, caller or host run. No serialized lease or revival by replacement channel. Bind cursors/observers to viewing channel. For committed attachments require canonical membership plus retained thread ref; staging/capabilities stay private. Fork retains authenticated refs before settings publication.

`sqliteutil` owns WAL-aware readonly preflight, integrity and complete product/read-state snapshots. No creation/migration on inspection or full snapshot on ordinary migration. [Recovery](flower-backup-and-recovery.md) owns replacement/retired backups.

## Frozen historical queue conversion

Migration-only `pendinginputlegacy` decodes session/options/context/defaults/resources and limits. 4→5 imports pending input idempotently via public API, records product authority and drops old tables transactionally. Track owner versions/canonical records, not a build journal.

## Resource and authorization retention

Retain claims for canonical refs including nested Fork/restored input. After activation page settings with complete descriptors; promote eligible admitted input. Failed recovery gates cleanup, not other threads. Media collection requires global inventory/write gate and idle. Bounded keyset maintenance/compaction drain with generation. Execution-authority cleanup reads only canonical scheduling facts (current turn, activity, last outcome, queued keys), never activates cold threads or loads bodies. Unavailable read cannot authorize deletion.

# Boundaries

Floret alone owns canonical history, execution, queues and their migrations. Historical bytes grant no current authority.

# Evidence

- `redeven:internal/ai/threadstore/schema.go` - Source.
- `redeven:internal/ai/flower_precise_stop_integration_test.go` - Real HTTP/SSE, restart, next provider input, delayed stop and replay.
- `redeven:internal/ai/flower_graceful_stop_integration_test.go` - Confirmed process exit and retained terminal output.
- `redeven:internal/envapp/ui_src/src/ui/FlowerSurface.decisionSurface.browser.test.tsx` - Frozen target, stable retries, rollover and unchanged presentation.
