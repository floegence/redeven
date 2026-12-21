---
type: Runtime Qualification
title: Redi context qualification methods and historical attribution limits
tags: [ai, flower, context, compaction, qualification]
lifecycle: active_evidence
reviewed_at: "2026-12-17"
---
# Summary

Qualify published Floret on Runtime with isolated fixtures, installed Ollama and official providers. Record sources, failures and gaps. Separate native tokens from visible characters. Host and reasoning differences prevent cache-only cost or latency attribution.

# Contract

Test [Runtime](../ai/model-context-runtime.md) with `REDEVEN_COMPACTION_RUNTIME_UI=1 GOWORK=off go test ./internal/ai -run '^TestFlowerCompactionRuntimeUI$' -count=1 -v` for SQLite/HTTP overflow, canonical operations/neighbors (one row each), collapse, refresh and empty wire arrays without upstream writes.

- `scripts/check_flower_context_deepseek.sh --compaction` isolates production parsers and configured credentials. Keep sanitized usage/screenshots.
- Run `scripts/check_flower_context_ollama.sh` outside CI/push. Small history needs one `noop/context_too_small`, retained facts and no summary. Separate manual crossing from growth (`engine/pre_request/threshold`). Check browser keyboard, tooltips, locales, errors and owned service/proxy/store cleanup.

# Evidence

Set `REDEVEN_FLOWER_CONTEXT_SOURCE_STATE_ROOT` to local Environment config. Run `floegence-test bash scripts/check_flower_prefix_compaction.sh`. Credential-free `--build-only` checks release and pre-feature host `1d2155797` (fetch if shallow), separate read-only locks, four identical current Go tests and linked checksums. Never downgrade incompatible hosts.

Use synthetic stores and read-only credentials. Preserve installed models/manifests.

- `--astra-hosted` runs three independent local Magpie `bps/gpt-6.3-astra` trials with native search and xhigh reasoning. Match ordered prefix through cut, system, tools and cache key. Require disabled tool choice, zero tool events, install and independent recall. Target ≥200,000 first-batch native input tokens and ≥95% cache reads. Report aggregate separately.
- Compare default `group/mag-gpt-6.2-sol` and `REDEVEN_FLOWER_SOL_ROUTE=bps/gpt-6.2-sol`. Three pairs per route match connection-bound model, window, output budget and local tools. Baseline requires stricter wire equality.
- Require configured summary >200k native input and two automatic installs on a local-tools fork. Match both predecessors' protected fields and ordered heads. Require >200k first shared input, one prior checkpoint on second, verbatim tails and old/new recall. `--shared` and `--over-200k` only probe.
- Shared controls use short reasoning and window-scaled manual input. Configured windows vary summary reasoning. Smaller `automatic_window_generations` uses measured increments, short trigger, two installs and ≥180,000 first-summary tokens. `REDEVEN_FLOWER_PREFIX_RECALL=1` tests 18 facts independently in long/configured windows.
- Compare wire and history to ordinary equal-rights request. Match ordered tool hashes (including hosted search), system instructions and covered native items. Only confirmed native output may extend prefix before final directive. No remote continuation. Check declarations and disabled execution on every split.
- Report full matrix, cleanup, missing facts, failures, usage, unavailable billing, faults, wire differences, causes, cache reads and summary/thread durations separately.

For Kimi Code privately pass `REDEVEN_KIMI_CONTEXT_TEST_ENDPOINT` and `REDEVEN_KIMI_CONTEXT_TEST_KEY` to `GOWORK=off go test ./internal/ai -run '^TestKimiCodeLive(ContextCalibration|FullWindowToolReplay)$' -count=1 -v`. Compare six-image pressure to native usage, lower threshold, install one summary and continue without tool execution. Replay two exchanges and six desktop/mobile previews with unchanged prefix fitting above 224,132 estimated tokens. `TestFlowerNativeInputAcrossHTTPProviders` covers fixture dispatch only.

October 25 v7.87.0 UI passed in 5.323 s after restoring canonical reading window and published SSE to fixture alone. No private-copy/provider rerun. Schema 23→24 passed original 1 s race timeout. Go/race/Node passed, nine browser failures matched e5781b318. See `flower_compaction_ui_test.go`, [managed context](../ai/flower-managed-model-context.md) and Git history.

# Boundaries

Keep full-run, migration and interaction gates separate. No push or universal accuracy claims.
