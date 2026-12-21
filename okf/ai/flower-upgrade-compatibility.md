---
type: Compatibility Contract
title: Redi historical writer acceptance
tags: [ai, compatibility, fixtures, release]
lifecycle: contract
reviewed_at: "2026-11-26"
---
# Summary

Verify released writer copies via public Floret, Redeven DTOs and browser Activity. Floret v7.102.0 covers unknown host work. Late receipts retain completing-run identity. Show historical/current `final_response_ownership` consistency errors without storage Retry.

# Contract

Pin Redeven `10ce4c15212c7f4b6d2a449507b9e47d6bc31d1a` and Floret `v7.5.0`. Bind archive/files/producer by SHA-256, commit, versions, Go toolchain, scenarios and IDs. Use synthetic copies and fake providers. Never auto-resume user tasks.

Retry the failed savepoint even under another turn’s passive receipt. Require source authority and new durable turn. v7.131.2 keeps failure in selected history with turn/run-authorized details. Logical format 19 excludes older binaries. Downgrade via consistent pre-upgrade backup.

v7.119.2 publishes background completions to selected windows. Recover via pending-binding locators. Keep settlements readable. Mark unobserved prior work unknown without replay.

v7.120.0 scopes Goal checks by branch. Preserve savepoint requests across storage timeouts. Reopened active Runtime or Web/Desktop **Confirm completion** may resolve `awaiting_confirmation` with write/execute and original thread/turn/run/actor. Never resend, re-execute, alter cancellations or infer completion. v7.120.1 inlines fitting text. Fetch only partial previews’ bodies.

`TestFlowerReleasedCompletedHostWorkHistory` checks [v7.106.2](../../internal/ai/testdata/host-work-completed-v7.106.2/manifest.json) status, attention/counts, bounded final and history via public reads, nested Fork, continuation, refused completed Retry and restart without replay.

# Turn-kind consumer contract

Generate TS type/predicate from `runtime.TurnKind` via `GOWORK=off go run ./internal/cmd/flower-turn-contract`. Enforce `--check`, Go tests and dependency boundary. Preserve omitted ordinary kind, compaction, Goal and host-work continuations. Reject unknown kinds/bad refs without synthetic input.

Check [one input, two replies](../../internal/flower_ui/src/testdata/hostWorkCompletedDetail.json) across serialization, adapter/cache, delta/reconnect and browser reopen. Activity alone cannot prove completion.

[Passive completion](terminal-tool-runtime.md) updates [one turn’s Activity](../../internal/flower_ui/src/testdata/hostWorkPassiveDetail.json) only. `TestTerminalCompletionStaysPassiveAndRetainsOutput/passive` checks Service/Floret, fake provider, PTY and restart. Review before `UPDATE_FLOWER_PASSIVE_HOST_WORK_FIXTURE=1`.

# Boundaries

CI verifies producer provenance. Exact-main pre-push checks [continuation and cold starts](../../scripts/check_flower_history_local.sh). Avoid startup scans. Isolate detail failures. Preserve history after failed continuation.

# Evidence

Floret v7.156.0 derived `thread-layout-v2` archives offline from immutable fixtures (member 10→11). `snapshot.py`, `prepare-conversation` and `install` compare records and public projections. Repack sealed matches only, check `verify-window`/`verify-pages` and pin digests.

- [Test](../../internal/ai/late_receipt_retry_test.go) verifies [database](../../internal/ai/testdata/late-receipt-v7.129.1/history.sqlite) SHA-256 `8d40d9a70a164bc64626d7de7a487fab3640034620776f439d89445691c1985b` before copy, then model input, both replies, failure and Retry authority after reopen. [Producer](https://github.com/floegence/floret/blob/c4153c8af023241c3756a833e46227ef48333801/runtime/testdata/late-work-v7.129.1/producer_test.go.txt) used Go 1.27.4, Floret v7.129.1 (`47f4dc7b3f98104406e46bd8426693ea30ec3a8d`, `h1:wPm1QNmvq5jJ1agNweTH/+7pUGFhhINjiStCbKzOWV0=`). A counted once, B answered, A settled before third-turn failure. Never regenerate via reader.

- `redeven:internal/ai/tool_correction_history_compatibility_test.go` - v7.69.1 failures across Retry/Send/Fork/restart.
- `redeven:internal/ai/testdata/upgrade/10ce4c152/manifest.json` - Fixture.
