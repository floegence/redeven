---
type: Compatibility Contract
title: Flower historical writer acceptance
tags: [ai, compatibility, fixtures, release]
lifecycle: contract
reviewed_at: "2026-11-19"
---
# Summary

Immutable fixtures come from locked released Redeven writers; current tests copy and verify them. The released Floret v7.102.0 host-work fixture also qualifies unknown-outcome history through the public runtime and Redeven DTO. Browser acceptance exercises the same serialized Activity contract.

Floret owns the run that completed a reply. Late tool completion does not change it. Current and historical `final_response_ownership` reasons use the consistency message without the storage retry action; ordinary storage failures remain distinct.

# Contract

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

- `redeven:internal/ai/tool_correction_history_compatibility_test.go` - Exact v7.69.1 failures through Retry/Send/Fork/restart.

- `redeven:internal/ai/testdata/upgrade/10ce4c152/manifest.json` - Tests.
