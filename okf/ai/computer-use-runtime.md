---
type: AI Tool Contract
title: Computer and browser use runtime
tags: [ai, computer-use, browser-use, targets]
lifecycle: contract
reviewed_at: "2026-12-15"
---
# Summary

ComputerUseRuntime owns targets, resources, control and script processes; Floret owns Agent lifecycle/effects/history. Prefer authorized commands for data, semantics for interaction and images for visual decisions. Stage viewing uses its independent bounded sampler; those samples never enter model history.

# Contract

## Live observation

Scope transient display facts to thread/turn/run. Verify public ownership and access independently of input. Private access needs pending interaction. Stop sampling on loss, switch or release.

Reauthorize and try the gate once per sample. Block on unread frames. Rate-limit skipped status for busy input or confirmed invalidation. Stop on unknown errors. Reuse sampler across public FPS revisions. Log only counts, skips, invalidations and first/peak latency.

## Execution
`computer_observe` reads bounded semantics and optional images. In `computer_exec`, `await ui.observe({emit:false})` returns full `observation.nodes` locally. `full:true` emits a snapshot. See [results](floret-redeven-adapter-and-projection.md) and [media](computer-use-media.md).

Use invocation grants. Opaque origins grant nothing. Selection identifies without reapproval. [Browser](computer-use-browser.md) JSONL/Native Messaging protocol 6 covers managed, CDP and Chrome targets, pauses, page selection, reveal, popups and confirmed progress despite failed reads. Native capture excludes Desktop windows and display fallback.

# Boundaries

[Qualification](computer-use-qualification.md) scopes managed benchmarks, Linux UI and macOS fixtures separately from complete Desktop and exact-main gates.

# Evidence

- `redeven:internal/ai/computer_runtime.go` - Source.
