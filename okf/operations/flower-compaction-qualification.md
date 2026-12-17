---
type: Runtime Qualification
title: Redi context qualification methods and historical attribution limits
tags: [ai, flower, context, compaction, qualification]
lifecycle: active_evidence
reviewed_at: "2026-12-17"
---
# Summary

Qualify published Floret context on production Runtime surfaces with isolated scripted, installed Ollama and official provider lanes. Preserve source identity, failed attribution and provider gaps. Native tokens and visible characters measure different scopes.

# Contract

[Runtime](../ai/model-context-runtime.md) owns budgets, usage and compaction. Run `REDEVEN_COMPACTION_RUNTIME_UI=1 GOWORK=off go test ./internal/ai -run '^TestFlowerCompactionRuntimeUI$' -count=1 -v`. Check scripted SQLite/HTTP overflow, canonical operations and neighbors, one row each, collapse/refresh and empty wire arrays without upstream writes.

- `scripts/check_flower_context_deepseek.sh --compaction` uses production parsers and configured credentials in bounded isolation. Retain sanitized accounting/screenshots.
- `scripts/check_flower_context_ollama.sh` runs outside CI/push. Small history requires one `noop/context_too_small`, retained facts and no summary request. Test manual crossing independently of growth (`engine/pre_request/threshold`). Verify keyboard, tooltips, localization and errors in browser. Close owned services/proxy/stores. Require successful exit.

# Evidence

Set `REDEVEN_FLOWER_CONTEXT_SOURCE_STATE_ROOT` to local Environment config. Run `floegence-test bash scripts/check_flower_prefix_compaction.sh` from checkout. Preflight (`--build-only` without credentials) builds release and pre-feature host `1d2155797` (fetch if shallow) with separate read-only locks, four identical current Go tests and verified linked checksums. Never downgrade an incompatible host.

- Use `--astra-hosted` for three independent synthetic runs through local Magpie `bps/gpt-6.3-astra` with native search and xhigh reasoning. Require the same ordered input through the cut, system, tools and cache key, an explicit disabled tool choice, no tool events, successful installation and independent recall. Check at least 200,000 native first-batch input tokens and 95% native cache reads there. Report the all-batch ratio separately. This is a qualification target, not a provider guarantee.
- Run both routes with synthetic stores and read-only credentials, preserving installed models/manifests. Default `group/mag-gpt-6.2-sol`, override `REDEVEN_FLOWER_SOL_ROUTE=bps/gpt-6.2-sol`. Match connection-bound model, window, output budget and local tools for three paired controls per route. Baseline retains stricter wire equality.
- Require configured-surface single summary >200k native input plus two successive automatic installations on a local-tools fork. Match both predecessors' protected fields and ordered heads. Require first shared input >200k, one previous checkpoint on second, verbatim tails and recall of original and added facts. `--shared` and `--over-200k` only probe.
- Shared control fixes short reasoning and scales disposable manual input to window. Configured windows exercise independent summary reasoning. Separately probe `automatic_window_generations` for smaller windows with measured increments, short trigger, two installations and 180,000-token first-summary minimum. `REDEVEN_FLOWER_PREFIX_RECALL=1` measures independent 18-fact recall in long and configured-window lanes.
- Compare wire and history separately against ordinary request with identical rights. Match ordered tool hashes including hosted search, system instructions and covered native items. Only confirmed native output may precede the final directive as an extension. Forbid remote continuation and execution. Verify retained declarations and disabled execution on every split.
- Require full matrix and separate cleanup proof. Report missing facts, failures, usage, unavailable billing, injected faults, wire differences, internal causes, cache reads, summary and thread durations separately. Host and reasoning differences defeat cache-only cost or latency attribution.

Official Kimi Code uses selected profile `REDEVEN_KIMI_CONTEXT_TEST_ENDPOINT` and `REDEVEN_KIMI_CONTEXT_TEST_KEY` privately through local test entry `GOWORK=off go test ./internal/ai -run '^TestKimiCodeLive(ContextCalibration|FullWindowToolReplay)$' -count=1 -v`. Synthetic only, no tool execution. Compare six-image pressure to native usage, lower threshold, install one summary and continue. Replay two exchanges and six desktop/mobile previews with unchanged prefix still fitting above 224,132 estimated tokens. `TestFlowerNativeInputAcrossHTTPProviders` covers fixture HTTP pressure/dispatch only.

October 25 v7.87.0 UI collapse/reopen/reload passed in 5.323 s after adding canonical reading window and published SSE to the failed fixture. Assertions and product unchanged. No private-copy/provider rerun. Schema 23→24 migration/adoption passed with original 1 s race timeout. Go/race/Node passed, nine browser failures matched e5781b318. No causal token share. See `flower_compaction_ui_test.go`, [managed context](../ai/flower-managed-model-context.md) and Git provider/cache history.

# Boundaries

Retain separate full-run, migration and interaction gates. Local results exclude push and universal accuracy claims.
