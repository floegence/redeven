---
type: AI Tool Contract
title: Computer and browser use runtime
tags: [ai, computer-use, browser-use, targets]
lifecycle: contract
reviewed_at: "2026-12-15"
---
# Summary

ComputerUseRuntime owns targets, resources, control and script processes. Floret owns Agent lifecycle, effects and history. Prefer authorized commands for data, semantics for interaction and images for visual decisions. Viewer samples never enter model history.

# Contract

## Live observation

Scope transient display facts to thread/turn/run. Verify public ownership/access separately from input. Require pending interaction for private access. Stop on loss, switch or release.

Reauthorize per sample with one gate attempt. Block on unread frames. Rate-limit skips for busy input or confirmed invalidation. Stop on unknown errors. Reuse sampler across public FPS changes. Log only counts, skips, invalidations and first/peak latency.

## Execution
`computer_observe` returns bounded semantics and optional images. In `computer_exec`, `await ui.observe({emit:false})` returns full `observation.nodes` locally. `full:true` emits a snapshot. See [results](floret-redeven-adapter-and-projection.md) and [media](computer-use-media.md).

Use invocation grants. Opaque origins grant nothing. Selection identifies without reapproval. [Browser](computer-use-browser.md) JSONL/Native Messaging protocol 6 covers managed, CDP and Chrome targets, pauses, page selection, reveal, popups and confirmed progress despite failed reads. Native capture excludes Desktop windows and display fallback.

# Boundaries

[Qualification](computer-use-qualification.md) separates managed benchmarks, Linux UI and macOS fixtures from Desktop and exact-main gates.

# Evidence

- `redeven:internal/ai/computer_runtime.go` - Source.
