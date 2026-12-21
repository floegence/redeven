---
type: AI Prompt Contract
title: Redi prompt and rule sources
tags: [ai, flower, prompts, context]
lifecycle: contract
reviewed_at: "2026-12-15"
---
# Summary

Redi profiles share an English host prompt for identity, resource boundaries and rendering syntax. The model chooses workflow and output from user intent and current context. Tool capabilities and runtime facts impose no general file-delivery workflow.

# Contract

Explain [HTML previews](../ui/flower-inline-media.md), absolute links (angle brackets for spaces/parentheses) and relevant setup. `file_present` excludes [scratch](flower-task-files.md). See [work profiles](../architecture/flower-work-profiles.md) for domain results.

Replace owner/project rules in Floret `TurnInput.Context`. Retry/Fork reuse admitted input. Isolated plugins exclude personal rules. Walk authorized roots/worktrees root-to-target, AGENTS.md first. Deduplicate sibling bodies. Report gaps/overflow. Continue unrelated work.

Targeted/pre-write reads share 48 KiB/batch. Search uses less. Floret budgets requests. Defer edits missing current guidance. Show sources only to model. Recheck versions. Credit intact admissions or current results in originating requests. Resend losses. Omitted bodies need consecutive pages from line one without simultaneous residency. `REDEVEN_FLOWER_RULE_DELIVERY=explicit` disables automatic mid-turn bodies for new executions. Separate rule edits. Never replay patches, parse shell syntax or infer grants.

Resolve [plugin skills](flower-agent-plugins.md) by installation and authority. Cards never activate. Report cwd, project, scratch, shell, roots and permissions without endpoint IDs/device comparisons. Terminal stays local. [Environment skill](redeven-env-operations.md) owns targets/refs. Separate facts from inference/advice. Reread gaps only. Computer selection/help bounds discovery, refs, images, coordinates and downloads. Reauthorize history.

# Boundaries

Redeven owns guidance/adapters. Floret owns interactions, approval, cancellation, validation, Goal and recovery. [Storage](../architecture/storage-ownership.md) governs placement/offline relocation. `.agents/skills` stays external.

# Evidence

- redeven:internal/ai/prompt_builder.go
- redeven:internal/ai/prompt_builder_tool_routing_test.go
- redeven:internal/ai/output_surface_integration_test.go
- redeven:internal/ai/output_choice_qualification_test.go
- redeven:internal/ai/flower_environment_context_integration_test.go
- redeven:internal/ai/environment_context_qualification_test.go
- [Qualification](../../internal/ai/tool_evidence_qualification_test.go) and [dispatch](../../internal/ai/tool_evidence_integration_test.go).

Check 2,000-byte base across grants/profiles/allowlists/text-only outputs and fenced/complete HTML. `TestE2E_FlowerOutputChoice` verifies artifacts/links with isolated config and secrets. `TestE2E_FlowerEnvironmentContext` uses real scratch and synthetic CLI. See `282f5170020f`. Exclude skips and synthetic receipts.
