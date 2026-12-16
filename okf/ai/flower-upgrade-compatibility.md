---
type: Compatibility Contract
title: Flower historical writer acceptance
tags: [ai, compatibility, fixtures, release]
lifecycle: contract
reviewed_at: "2026-11-26"
---
# Summary

Verify copies from locked released writers through public Floret, Redeven DTOs and serialized browser Activity. Floret v7.102.0 covers unknown host work. Late receipts preserve completing-run identity. Render historical/current `final_response_ownership` as consistency errors without storage Retry.

# Contract

Baseline Redeven `10ce4c15212c7f4b6d2a449507b9e47d6bc31d1a`, Floret `v7.5.0`. Bind archive, files and producer by SHA-256 plus commit, versions, Go toolchain, scenarios and canonical IDs. Use synthetic copies and fake providers. Never auto-resume user tasks.

Retry the failed turn's savepoint even with another turn's passive receipt as parent. Require source execution authority and a new durable turn. v7.131.2 retains original failure in selected history with turn/run-authorized details. Logical format 19 fences older binaries. Restore consistent pre-upgrade backup to downgrade.

v7.119.2 publishes background completions to selected windows. Recover cold work by canonical pending-binding locators. Keep settlements readable and mark unobserved prior work unknown without replay.

v7.120.0 scopes Goal checks by branch. Repeated storage timeouts preserve original savepoint request. Reopened active Runtime or Web/Desktop **Confirm completion** may resolve `awaiting_confirmation` with write/execute and original thread/turn/run/actor. Never resend, re-execute, alter cancellations or infer completion from failures/savepoints. v7.120.1 inlines fitting live text. Fetch bodies for partial previews only.

Verify status, attention/counts, bounded final and rendered history. `TestFlowerReleasedCompletedHostWorkHistory` uses the [v7.106.2 fixture](../../internal/ai/testdata/host-work-completed-v7.106.2/manifest.json) with public reads, nested Fork, continuation, rejected completed Retry and restart without replay.

# Turn-kind consumer contract

Generate TS type/predicate from `runtime.TurnKind` via `GOWORK=off go run ./internal/cmd/flower-turn-contract`. Enforce `--check`, Go tests and dependency boundary. Preserve omitted ordinary kind, compaction, Goal and host-work continuations. Reject unknown kinds/malformed refs without synthesizing input.

Verify [one input and two replies](../../internal/flower_ui/src/testdata/hostWorkCompletedDetail.json) through serialized current, adapter/cache, delta/reconnect and browser reopen. Activity alone cannot establish completion.

[Passive terminal completion](terminal-tool-runtime.md) has a [one-turn fixture](../../internal/flower_ui/src/testdata/hostWorkPassiveDetail.json) with updated Activity only. `TestTerminalCompletionStaysPassiveAndRetainsOutput/passive` checks Service/Floret current, fake provider, real PTY and restart. Review before `UPDATE_FLOWER_PASSIVE_HOST_WORK_FIXTURE=1`.

# Boundaries

CI checks immutable producer provenance. Exact-main pre-push owns [continuation and cold-start isolation](../../scripts/check_flower_history_local.sh). No startup scans. Isolate detail failures and keep history readable on continuation failure.

# Evidence

Floret v7.156.0 offline operator derived `thread-layout-v2` archives from immutable writer fixtures (member 10→11). `snapshot.py`, `prepare-conversation` and `install` compare canonical records and public projections. Repack sealed matches only, check `verify-window` and `verify-pages`, pin digests.

- [Released-writer test](../../internal/ai/late_receipt_retry_test.go) verifies [synthetic database](../../internal/ai/testdata/late-receipt-v7.129.1/history.sqlite) SHA-256 `8d40d9a70a164bc64626d7de7a487fab3640034620776f439d89445691c1985b` before copy, then model input, both replies, failure and retry authority across reopen. [Frozen producer](https://github.com/floegence/floret/blob/c4153c8af023241c3756a833e46227ef48333801/runtime/testdata/late-work-v7.129.1/producer_test.go.txt) used Go 1.27.4, Floret v7.129.1 (`47f4dc7b3f98104406e46bd8426693ea30ec3a8d`, `h1:wPm1QNmvq5jJ1agNweTH/+7pUGFhhINjiStCbKzOWV0=`). A counted once, B answered, A settled before third-turn provider failure. Never regenerate via reader.

- `redeven:internal/ai/tool_correction_history_compatibility_test.go` - Exact v7.69.1 failures through Retry/Send/Fork/restart.

- `redeven:internal/ai/testdata/upgrade/10ce4c152/manifest.json` - Tests.
