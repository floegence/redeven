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

The base defines [HTML preview](../ui/flower-inline-media.md) and absolute file links (angle brackets for spaces/parentheses), not a tool order or report template. Explain setup only when relevant. Workspace facts identify [scratch](flower-task-files.md) as ineligible for delivery. The `file_present` definition describes eligible locations for the current workspace. [Work profiles](../architecture/flower-work-profiles.md) retain domain-specific results and interfaces.

Ordinary submissions capture owner rules and the selected project chain in Floret `TurnInput.Context`; Retry/Fork use admitted input. Isolated plugins exclude personal rules. The current list replaces older lists. Within authorized roots/worktrees present sources root-to-target, AGENTS.md first, identical sibling bodies once. Report incomplete discovery or overflow; unrelated work may proceed.

Targeted reads and pre-write discovery share 48 KiB per batch; search limits are smaller. Floret budgets the rendered request. Missing/revoked guidance defers the whole affected edit before mutation: model sees sources, Activity sees no write. Credit only intact admitted records or this execution's intact results in the request that produced tool calls. Recheck versions. Resend lost confirmed guidance; if new delivery was omitted, require consecutive pages from line one. Pages prove delivery, not simultaneous residency. Service setting `REDEVEN_FLOWER_RULE_DELIVERY=explicit` disables automatic mid-turn bodies for new executions. Never replay a saved patch. Edit rules separately from governed files. Shell syntax is not interpreted; rules grant no authority. Public details omit bodies.

[Plugin skills](flower-agent-plugins.md) use installation-qualified selectors and current authority, not another loader. Context reports cwd/project/scratch/shell/roots/permissions, not endpoint IDs or device comparisons. Terminal is local; [environment skill](redeven-env-operations.md) owns configured targets and follow-up refs. Cards do not activate skills. Separate observation, inference and advice; reread only missing evidence. Computer selection/help owns bounded discovery, refs, images, coordinates and downloads. Historical primitives require current authority.

# Boundaries

Redeven owns product identity, output guidance and adapters. Floret owns interactions, approval, cancellation, context validation, Goal and recovery. No new schema, migration or lifecycle. [Storage ownership](../architecture/storage-ownership.md) defines managed placement and offline relocation; `.agents/skills` is an explicit external scope.

# Evidence

- redeven:internal/ai/prompt_builder.go
- redeven:internal/ai/prompt_builder_tool_routing_test.go
- redeven:internal/ai/output_surface_integration_test.go
- redeven:internal/ai/output_choice_qualification_test.go
- redeven:internal/ai/flower_environment_context_integration_test.go
- redeven:internal/ai/environment_context_qualification_test.go
- [Evidence decisions](../../internal/ai/tool_evidence_qualification_test.go) and [real dispatch](../../internal/ai/tool_evidence_integration_test.go) distinguish inline evidence, omitted output and retained completion.

Test the 2,000-byte base across permissions/profiles/allowlists and provider text without files. HTML requires a preview fence or complete document. Opt-in `TestE2E_FlowerOutputChoice` preserves original config/secrets and checks artifacts/content/links against provider, turn, tool and file evidence. `TestE2E_FlowerEnvironmentContext` uses real scratch and synthetic CLI, not a remote connection. Git `282f5170020f` retains options/counts; skips or synthetic receipts prove no execution.
