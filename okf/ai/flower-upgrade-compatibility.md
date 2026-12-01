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

An explicit Retry uses the failed turn's savepoint, even when its parent is another turn's passive receipt. Flower checks source execution authority before Retry, and a successful admission requires a durable new turn. Floret v7.131.2 keeps the original failure visible in the selected history window after Retry. Its details still require authorization for the exact turn and run. Floret logical format 19 fences older runtimes; downgrade only with a consistent pre-upgrade backup.

The compatibility baseline is Redeven `10ce4c15212c7f4b6d2a449507b9e47d6bc31d1a` with published Floret `v7.5.0`.

The manifest binds the archive, every stored file and producer by SHA-256 and records source commit, Floret version, Go toolchain, scenario names and canonical IDs needed by assertions.

Qualification uses fake providers and copied synthetic data; production startup never resumes a user's task automatically.

Floret v7.119.2 and later publish background completions to the selected reading window and use canonical pending-binding locators for cold recovery. Settled work stays readable; unobserved work from a previous executor becomes unknown without replay. Flower does not infer execution from Activity state or maintain a second work index.

Floret v7.120.0 owns branch-scoped Goal checks and completed-turn confirmation. A repeated storage timeout leaves the original request at its save point. An active runtime can confirm it after reopening; Web and Desktop also expose **Confirm completion** for `awaiting_confirmation`. The host requires write and execution permission and matches the original thread, turn, run and acting identity. Confirmation never resends input, executes a tool or changes a cancelled turn. Ordinary save points and historical failures are not completion evidence; Redeven does not rewrite them.

Floret v7.120.1 streams complete in-budget live text inline; only partial previews require body reads.

Compatibility checks must cover legal
status values, attention/counts, bounded final presentation, and rendered history;
API symbol compatibility and database-open success alone are insufficient. The immutable [v7.106.2 completed fixture](../../internal/ai/testdata/host-work-completed-v7.106.2/manifest.json)
retains its exact published writer, frozen module files and checksums. `TestFlowerReleasedCompletedHostWorkHistory` qualifies completed history, forks,
nested forks, explicit continuation, rejected completed-turn Retry and restart
through public product APIs without startup replay.

# Turn-kind consumer contract

The selected published Floret module owns `runtime.TurnKind`. Generate the
shared TypeScript type and predicate with
`GOWORK=off go run ./internal/cmd/flower-turn-contract`; `--check` compares the
committed output with public Go export data. The ordinary Go contract test and dependency
boundary reject drift, including additive upstream values. Ordinary turns omit
kind; compaction, Goal continuation and host-work continuation retain theirs.
Never drop a valid kind or synthesize a user request to make history load.

Previously admitted host-work continuation turns remain valid history. The
reviewed synthetic
[detail fixture](../../internal/flower_ui/src/testdata/hostWorkCompletedDetail.json)
retains both final answers and one admitted user message. Its serialized current
passes the real frontend adapter, indexed cache,
new-turn live delta/reconnect and browser reopening. Unknown kinds and malformed references remain
errors. Activity-only checks do not qualify a complete conversation response.

New terminal completion is [passive](terminal-tool-runtime.md).
`TestTerminalCompletionStaysPassiveAndRetainsOutput/passive` recreates the
complete canonical current through the real Service, published Floret, fake
provider and real PTY, then reads it after restart. Its separate
[passive fixture](../../internal/flower_ui/src/testdata/hostWorkPassiveDetail.json)
has one turn and an updated terminal Activity, with no unsolicited answer.
Regenerate only after review with `UPDATE_FLOWER_PASSIVE_HOST_WORK_FIXTURE=1`.

# Boundaries

Historical producers are immutable evidence, never production dependencies. CI checks provenance only. The exact-main local pre-push runs [historical continuation and cold-start isolation](../../scripts/check_flower_history_local.sh). An unreadable selected detail cannot block other conversations or New chat; a continuation failure does not invalidate readable history. Never scan conversations to qualify application startup.

# Evidence

The derived `thread-layout-v2` archives pair with the immutable writer fixtures. The published Floret v7.156.0 offline operator converted member format 10 to 11 using `snapshot.py`, `prepare-conversation` and `install`. Preparation compares each member's canonical records and public projections. Only files matching the sealed candidate were repacked. `verify-window` and `verify-pages` checked the installed copies. The fixture reader pins each resulting archive digest.

- The [released-writer product test](../../internal/ai/late_receipt_retry_test.go) verifies the model input, both replies, the original error and retry authorization before and after reopening. It checks SHA-256 `8d40d9a70a164bc64626d7de7a487fab3640034620776f439d89445691c1985b` before copying the [synthetic database](../../internal/ai/testdata/late-receipt-v7.129.1/history.sqlite). The [frozen producer](https://github.com/floegence/floret/blob/c4153c8af023241c3756a833e46227ef48333801/runtime/testdata/late-work-v7.129.1/producer_test.go.txt) used Go 1.27.4 and published Floret v7.129.1 (`47f4dc7b3f98104406e46bd8426693ea30ec3a8d`, `h1:wPm1QNmvq5jJ1agNweTH/+7pUGFhhINjiStCbKzOWV0=`). Run A dispatched one counting tool, run B answered, and A's receipt arrived during the third turn, before its provider failed. Never regenerate the seed with the reader under test.

- `redeven:internal/ai/tool_correction_history_compatibility_test.go` - Exact v7.69.1 failures through Retry/Send/Fork/restart.

- `redeven:internal/ai/testdata/upgrade/10ce4c152/manifest.json` - Tests.
