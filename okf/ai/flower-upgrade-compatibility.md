---
type: Compatibility Contract
title: Flower historical writer acceptance
tags: [ai, compatibility, fixtures, release]
lifecycle: contract
reviewed_at: "2026-11-26"
---
# Summary

Immutable fixtures come from locked released Redeven writers; current tests copy and verify them. The released Floret v7.102.0 host-work fixture also qualifies unknown-outcome history through the public runtime and Redeven DTO. Browser acceptance exercises the same serialized Activity contract.

Floret owns the run that completed a reply. Late tool completion does not change it. Current and historical `final_response_ownership` reasons use the consistency message without the storage retry action; ordinary storage failures remain distinct.

# Contract

Baseline: Redeven `10ce4c15212c7f4b6d2a449507b9e47d6bc31d1a`, Floret `v7.5.0`. Manifest binds archive, files and producer by SHA-256, with commit, Floret version, Go toolchain, scenarios and canonical IDs. Qualify copied synthetic data with fake providers. Startup never resumes a user's task automatically.

Retry from failed turn's savepoint, including a different turn's passive receipt as parent. Verify source execution authority; require a durable new turn. v7.131.2 preserves original failure in selected history after Retry; details remain turn/run authorized. Logical format 19 fences older runtimes. Downgrade needs consistent pre-upgrade backup.

v7.119.2 publishes background completions to the selected window and uses canonical pending-binding locators for cold recovery. Settled work stays readable; unobserved work from a former executor becomes unknown, without replay. Activity is no execution index. v7.120.0 owns branch-scoped Goal checks and completed-turn confirmation. Repeated storage timeout preserves original request at savepoint. Reopened active runtime or Web/Desktop **Confirm completion** can resolve `awaiting_confirmation`. Require write/execute and original thread/turn/run/acting identity. Never resend, re-execute, change cancelled turns or infer completion from an ordinary savepoint/failure. v7.120.1 delivers complete in-budget live text inline; only partial previews require body reads.

Verify legal status, attention/counts, bounded final presentation and rendered history, not just symbols or DB open. The [v7.106.2 completed fixture](../../internal/ai/testdata/host-work-completed-v7.106.2/manifest.json) retains writer/modules/checksums. `TestFlowerReleasedCompletedHostWorkHistory` reads completed work through public product APIs, Fork/nested Fork, explicit continuation, rejected completed-turn Retry and restart without replay.

# Turn-kind consumer contract

Generate shared TS type/predicate from published `runtime.TurnKind` with `GOWORK=off go run ./internal/cmd/flower-turn-contract`. `--check`, Go contract tests and dependency boundary reject drift, including added values. Ordinary turns omit kind; retain compaction, Goal and host-work continuation kinds. Never discard valid turns or synthesize input.

The [admitted continuation fixture](../../internal/flower_ui/src/testdata/hostWorkCompletedDetail.json) retains both final replies and one user message. Verify serialized current through frontend adapter/cache, new-turn delta/reconnect and browser reopening. Unknown kind/malformed ref fails. Activity alone cannot qualify a complete response.

New terminal completion is [passive](terminal-tool-runtime.md). `TestTerminalCompletionStaysPassiveAndRetainsOutput/passive` checks canonical current with Service, Floret, fake provider and real PTY, then restart. Its [separate fixture](../../internal/flower_ui/src/testdata/hostWorkPassiveDetail.json) has one turn, updated terminal Activity and no unsolicited answer. Regenerate only after review via `UPDATE_FLOWER_PASSIVE_HOST_WORK_FIXTURE=1`.

# Boundaries

Released producers are immutable evidence, never runtime dependencies. CI checks provenance; exact-main pre-push owns [historical continuation/cold-start isolation](../../scripts/check_flower_history_local.sh). Failed detail cannot block other chats/New; failed continuation does not invalidate readable history. Never scan chats to qualify startup.

# Evidence

The derived `thread-layout-v2` archives pair with the immutable writer fixtures. The published Floret v7.156.0 offline operator converted member format 10 to 11 using `snapshot.py`, `prepare-conversation` and `install`. Preparation compares each member's canonical records and public projections. Only files matching the sealed candidate were repacked. `verify-window` and `verify-pages` checked the installed copies. The fixture reader pins each resulting archive digest.

- The [released-writer product test](../../internal/ai/late_receipt_retry_test.go) verifies the model input, both replies, the original error and retry authorization before and after reopening. It checks SHA-256 `8d40d9a70a164bc64626d7de7a487fab3640034620776f439d89445691c1985b` before copying the [synthetic database](../../internal/ai/testdata/late-receipt-v7.129.1/history.sqlite). The [frozen producer](https://github.com/floegence/floret/blob/c4153c8af023241c3756a833e46227ef48333801/runtime/testdata/late-work-v7.129.1/producer_test.go.txt) used Go 1.27.4 and published Floret v7.129.1 (`47f4dc7b3f98104406e46bd8426693ea30ec3a8d`, `h1:wPm1QNmvq5jJ1agNweTH/+7pUGFhhINjiStCbKzOWV0=`). Run A dispatched one counting tool, run B answered, and A's receipt arrived during the third turn, before its provider failed. Never regenerate the seed with the reader under test.

- `redeven:internal/ai/tool_correction_history_compatibility_test.go` - Exact v7.69.1 failures through Retry/Send/Fork/restart.

- `redeven:internal/ai/testdata/upgrade/10ce4c152/manifest.json` - Tests.
