---
type: AI Prompt Contract
title: Flower prompt and rule sources
tags: [ai, flower, prompts, context]
lifecycle: contract
reviewed_at: "2026-12-15"
---
# Summary

Every Flower run profile shares one host English base prompt defining assistant identity, resource boundaries and rendering syntax. The model chooses its workflow and output form from user intent and current context. Tool capabilities and runtime facts do not impose a general file-delivery workflow.

# Contract

Define [HTML previews](../ui/flower-inline-media.md) and absolute links (angle brackets for spaces/parentheses). Explain setup when relevant. `file_present` declares eligible locations, excluding [scratch](flower-task-files.md). Keep domain results in [work profiles](../architecture/flower-work-profiles.md).

Capture owner and project rules in Floret `TurnInput.Context`. Retry/Fork use admitted input. Exclude personal rules from isolated plugins. Replace prior lists. Traverse authorized roots/worktrees root-to-target, AGENTS.md first, deduplicating identical sibling bodies. Report gaps or overflow while allowing unrelated work.

Share 48 KiB/batch across targeted and pre-write reads. Search uses smaller limits. Floret budgets rendered requests. Missing/revoked guidance defers affected edits without writes. Show sources to model only. Recheck versions. Credit intact admissions or current execution results in the originating model request. Resend lost guidance. For omitted new bodies require consecutive pages from line one, proving delivery without simultaneous residency. `REDEVEN_FLOWER_RULE_DELIVERY=explicit` disables automatic mid-turn bodies for new executions. Separate rule edits, never replay patches or interpret shell syntax. Rules convey no grants.

Resolve [plugin skills](flower-agent-plugins.md) by installation and current authority. Cards never activate them. Report cwd/project/scratch/shell/roots/permissions without endpoint IDs or device comparisons. Terminal is local. [Environment skill](redeven-env-operations.md) owns configured targets and refs. Separate observations from inference/advice. Reread gaps only. Computer selection/help bounds discovery, refs, images, coordinates and downloads. Reauthorize historical primitives.

# Boundaries

Redeven owns product guidance and adapters. Floret owns interactions, approval, cancellation, validation, Goal and recovery. See [storage](../architecture/storage-ownership.md) for placement and offline relocation. `.agents/skills` is explicitly external.

# Evidence

- redeven:internal/ai/prompt_builder.go
- redeven:internal/ai/prompt_builder_tool_routing_test.go
- redeven:internal/ai/output_surface_integration_test.go
- redeven:internal/ai/output_choice_qualification_test.go
- redeven:internal/ai/flower_environment_context_integration_test.go
- redeven:internal/ai/environment_context_qualification_test.go
- [Evidence decisions](../../internal/ai/tool_evidence_qualification_test.go) and [real dispatch](../../internal/ai/tool_evidence_integration_test.go) distinguish inline evidence, omitted output and retained completion.

Check the 2,000-byte base across grants, profiles, allowlists and text-only outputs. Require fenced or complete HTML. Opt-in `TestE2E_FlowerOutputChoice` preserves config/secrets and verifies artifacts/content/links against provider, turn, tool and files. `TestE2E_FlowerEnvironmentContext` uses real scratch and synthetic CLI. Git `282f5170020f` retains options/counts. Exclude skips and synthetic receipts from execution evidence.
