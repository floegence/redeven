---
type: Qualification Contract
title: Flower Ollama task qualification
tags: [flower, ollama, tasks, qualification]
lifecycle: active_evidence
reviewed_at: "2026-11-01"
---
# Summary

Explicit Ollama qualification uses the installed model, production Flower and published Floret. Verify real tool effects, files, processes, canonical views and streams. Failures remain failures without simulated substitutes or automatic reruns. Tests own cleanup and preserve source credentials/configuration.

# Contract

`scripts/check_flower_tasks_ollama.sh` verifies exact Ollama Chat history with model-chosen tools. Add `--interleavings` for combined cases.

- Read, sum, write and verify structured data, then modify next turn.
- Stop generation or owned terminal. Keep confirmed effects, block late writes and cancellation retries, accept new work.
- Verify optimistic queue edits, stale rejection, deletion, executed order, conflicting keys and Send now cancellation/promotion. Reject consumed edits and duplicate execution.
- Stop/restart during generation, approval and Ask User including queue edits. Promote once, block stale/canceled answers. Replay identical approval once across restart, reject conflicts.
- Preserve one original write across two interrupted continuations, concurrent Retry and queued input.
- Queue permission changes. Reject active model changes. Preserve approvals across repeated readonly/approval/full-access transitions, stop/restart, stale/fresh approvals, post-effect failure and downgrade/retry.

Remove owned stores/files/services/processes. Keep reports.

# Boundaries

[Thread runtime](../ai/floret-thread-runtime.md) owns commands, cancellation, queues and Retry. Fault injection covers recovery only. Endpoint reliability, live Desktop and deterministic delegation/permissions require separate evidence.

# Evidence

- `redeven:scripts/check_flower_tasks_ollama.sh`: explicit published-dependency runner.
- `redeven:internal/ai/run_e2e_ollama_tasks_test.go`: model-driven effects, faults and product commands.
- Deterministic cases cover role-free schema, exact delegation text, all three inherited
  permission modes, historical readonly and canonical steering/spawn replay.
