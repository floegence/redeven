---
type: Qualification Contract
title: Redi Ollama task qualification
tags: [flower, ollama, tasks, qualification]
lifecycle: active_evidence
reviewed_at: "2026-11-01"
---
# Summary

Explicit Ollama qualification uses the installed model, production Redi and published Floret. Verify real tool effects, files, processes, canonical views and streams. Failures remain failures without simulated substitutes or automatic reruns. Tests own cleanup and preserve source credentials/configuration.

# Contract

Run `scripts/check_flower_tasks_ollama.sh` for exact Ollama Chat history with model-selected tools. Add `--interleavings` for combined cases.

- Read, sum, write and verify structured data. Modify next turn.
- Stop generation/owned terminal. Preserve effects, reject late writes and cancellation retries, accept new work.
- Test optimistic queue edits, deletion, order, key conflicts and Send now cancellation/promotion. Reject stale/consumed edits and duplicate execution.
- Restart during generation, approval or Ask User with queue edits. Promote once. Reject stale/canceled answers. Replay identical approval once across restart, rejecting conflicts.
- Require one write across two interrupted continuations, concurrent Retry and queued input.
- Queue permissions, reject active model changes. Preserve approval across repeated readonly/approval/full-access changes, restart, stale/fresh approvals, post-effect failure and downgrade/retry.

# Boundaries

[Thread runtime](../ai/floret-thread-runtime.md) owns command/queue semantics. Inject faults only for recovery. Qualify endpoint reliability, Desktop and deterministic delegation separately. Retain reports after cleanup.

# Evidence

- `redeven:scripts/check_flower_tasks_ollama.sh` - Runner.
- `redeven:internal/ai/run_e2e_ollama_tasks_test.go` - Effects and faults.
- Deterministic tests cover role-free schema, exact delegation, three inherited permission modes, historical readonly and canonical steering/spawn replay.
