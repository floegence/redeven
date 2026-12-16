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

Control owns transient display facts for its thread, turn and run. Public admission checks ownership and thread access without waiting for input. Samples reauthorize and try the gate once. Private access requires a pending interaction. Loss, switch or release stops all target samplers.

Unread frames block capture. Busy input or confirmed read invalidation skips a sample with rate-limited status. Unknown errors stop viewing. Public FPS revisions reuse the sampler. Log counts, skips, invalidations and first-frame and peak capture latency only.

## Execution
computer_observe reads bounded semantics and optional images. In computer_exec, await ui.observe({emit:false}) returns full observation.nodes locally. full:true emits a snapshot instead of a diff. See [results](floret-redeven-adapter-and-projection.md) and [media](computer-use-media.md).

Each invocation uses its authorization snapshot. Opaque origins grant nothing. Selection identifies the target without reconfirming authorized work.

[Browser](computer-use-browser.md) JSONL and Native Messaging protocol 6 cover managed profiles, CDP and local Chrome, Runtime pauses, explicit page selection, reveal, popups and confirmed progress on failed observation. Native capture excludes Desktop windows and never expands to the display on failure.

# Boundaries

The [qualification contract](computer-use-qualification.md) owns acceptance and performance evidence. The paired managed-browser benchmark, complete Linux UI scope and macOS native fixtures pass their declared scopes; complete Desktop qualification and exact-main integration remain required for delivery.

# Evidence

- `redeven:internal/ai/computer_runtime.go` - Source.
