---
type: Storage Contract
title: Flower storage ownership and migrations
tags: [ai, storage, sqlite, migrations, floret]
lifecycle: contract
reviewed_at: "2026-11-29"
---
# Summary

Floret owns canonical Agent formats; Redeven owns product facts and uploads. Unknown, future, drifted or invalid state blocks Flower without resetting data or disabling the core Runtime. Floret owns bounded startup recognition and background per-thread migration.

# Contract

## Storage owners

Use the exact published Floret pin in `go.mod` with `GOWORK=off`. v7.112.0 owns segmented sources, hashes/indexes/references and quotas (64 MiB/source, 1 GiB/backend logical text). Quota failure retains committed prefix with incomplete status, never evicts unrelated bodies. No implicit TTL; folding/compaction is not deletion. Fork shares an immutable watermark; last-owner deletion reclaims. Retain old inline readers. Floret owns 38→39/logical 13→14 and preserves released schema-38/logical-13 fingerprint; Redeven adds no body DB, index, lifecycle ledger or upstream migration.

Publish each verified dependency closure atomically before retiring sources. v2–v5 reserve historical IDs through resumable scan before creation; segmented stores admit immediately. Use public preparation/status/media, never decode upstream records. Published v7.87.0 avoids hidden Activity preparation on startup and retains metadata, batches explicit locator writes, skips same-value upserts and bounds its in-memory manifest cache. First disclosure may prepare complete selected activity, not field-granular cold reads.

Stop freezes exact displayed `turn_id`, `run_id` and `client_request_id` through both hosts/HTTP/RPC. Retry unknown Stop after resync with same target/key; replacement is never stopped. Stale returns conflict; only legacy omissions of all optional targets allowed. Interactive Stop uses Floret's `CancelAck` without requesting a full conversation view. Its acknowledgment is not settlement. Floret owns cancel/shutdown/context settlement and projects terminal facts plus partial output into next context; no host history/process inference. Stop preserves queue; [Send now](../ui/flower-turn-launcher.md#submission) is separately owned. Read-state failure cannot block Runtime construction or create a synthetic record.

[Agent Plugins](flower-agent-plugins.md) own separate product schema-1 registry/snapshots/installations and SecretsStore schema-4 references, never history.

## Thread directories

Product 18→19 adds a singleton workspace owner without rekeying any threads or uploads. The 17→18 migration still records each thread's ownership root. Before the durable Flower service becomes ready, its local settings partition is bound transactionally to the persistent Runtime identity from host configuration. Reopening verifies the same tuple; a different Runtime or partition fails closed. Binding does not grant Cloud access or infer ownership of old Cloud namespaces. Ephemeral sessions use a separate in-memory store.

Product 14→15 removed the per-command directory mode. Product 15→16 binds the selected cwd for new ordinary conversations only; existing rows retain their directory and execution options. [Working files](flower-task-files.md) owns scratch preparation; no Floret change.

## Execution configuration

A terminal started from a shared workspace turn retains the originating Cloud session lifetime. Closing that session stops its process group and settles its workload. Concurrent local sessions keep their own processes.

Product 11→12 adds bounded provider/model/RunOptions to admission authority for continuation, not lifecycle. Historical rows remain valid without invented config. Floret owns host-work/results/notices and unknown recovery.

## Readonly checks and owner transactions

Use `redeven env flower-scopes --state-root PATH` on a stopped Runtime to inspect a verified v17 or newer supported product settings store without upgrading it. The JSON report identifies the configured persistent Runtime and counts settings and root candidates per original endpoint and namespace. Dedicated threads can contribute to the candidate count. Inspection uses the Runtime lock and the product schema verifier. Missing or unsupported stores report an error.

`redeven env flower-history-access --state-root PATH` shows the Cloud binding and audiences for ordinary local roots. On a stopped Runtime, `--grant BINDING_ID --generation N` grants read access for that exact binding. With `--workspace`, members who also have read, write and execute permissions may create and continue ordinary workspace conversations. A new read grant downgrades a workspace grant; `--revoke` removes both. Rebinding or expiry invalidates either grant. Historical Cloud namespaces retain their ownership. Neither grant maps personal identities or includes automation, plugin-managed or canvas conversations.

Workspace collaboration uses the local catalog partition, not the acting endpoint, for settings and disposable files. Each turn retains its submitting user, endpoint and channel. Restoring shared execution requires the matching live channel and current workspace authority. Committed attachments require canonical item membership and a retained thread reference; staged uploads and their capabilities remain private. A fork retains the source's authenticated references before publishing its settings. Read access alone exposes neither pending inputs, approvals, live tool previews nor the working directory. Cursors and history observers are bound to the viewing channel.

`sqliteutil` owns WAL-aware read-only preflight, integrity and complete product/read-state snapshots; no creation/migration on inspection. Owners migrate transactionally without full startup snapshots. [Recovery](flower-backup-and-recovery.md) handles admitted replacements and retired backups.

In Desktop, the host manages the same grant on a running Runtime under its Cloud connection. The private control channel returns the verified binding and an opaque settings version. Saving compares that version inside the configuration transaction; an old preview cannot update a replacement binding or overwrite a later decision, even if the mode has since returned to the same value. An inactive binding cannot gain access. Changing access closes that binding's existing Cloud sessions, leaving local and Gateway access intact. Refresh after an unknown result; never automatically replay the write.

Every shared model request and authorized tool effect requires current workspace authority at execution admission. In-flight admissions inherit cancellation from the exact authenticated Cloud session as well as their caller and host run; a replacement channel cannot revive them. The session lifetime is process-local, never a serialized grant.

## Frozen historical queue conversion

Migration-only `pendinginputlegacy` decodes historical session/options/context/defaults/resources and limits. Product 4→5 uses public idempotent pending-input import, records product authority and drops old tables in the transaction. Progress uses owner versions/canonical records, not a build journal.

## Resource and authorization retention

Retain upload claims for all canonical refs including nested Fork and restored input. After activation, page settings with complete descriptors and promote eligible admitted input. Failures keep cleanup gated while other threads recover. Media collection keeps global inventory/write gate/idle requirement. Bounded keyset maintenance and compaction drain with generation.

Execution-authority cleanup reads only canonical scheduling state (current turn, activity, last outcome and queued request keys). It must not activate cold threads or load message bodies. An unavailable read cannot authorize deletion.

# Boundaries

Floret is the sole authority for canonical history, execution and queue semantics. Historical byte interpretation never grants current execution permission.

# Evidence

- `redeven:internal/ai/threadstore/schema.go` - Source.
- `redeven:internal/ai/flower_precise_stop_integration_test.go` - Real HTTP/SSE, restart, next provider input, delayed stop and replay.
- `redeven:internal/ai/flower_graceful_stop_integration_test.go` - Confirmed process exit and retained terminal output.
- `redeven:internal/envapp/ui_src/src/ui/FlowerSurface.decisionSurface.browser.test.tsx` - Frozen target, stable retries, rollover and unchanged presentation.
