---
type: AI Prompt Contract
title: Flower prompt and rule sources
tags: [ai, flower, prompts, context]
lifecycle: contract
reviewed_at: "2026-11-26"
---
# Summary

Every Flower run profile shares one host English base prompt defining assistant identity, resource boundaries and rendering syntax. The model chooses its workflow and output form from user intent and current context. Tool capabilities and runtime facts do not impose a general file-delivery workflow.

# Contract

`internal/ai/prompt_builder.go` supplies the English base across profiles. Address the request; explain setup only when needed. It describes [HTML preview](../ui/flower-inline-media.md) and absolute Markdown links (angle brackets for spaces/parentheses), not greeting templates, mandatory artifacts, report examples or tool order. [Task-file context](flower-task-files.md) reports scratch, retention, cleanup and Fork ownership, not final destination. Tool contracts govern effects: `file_present` exposes existing authorized files, not a completion requirement. [Work profiles](../architecture/flower-work-profiles.md) retain domain results/interfaces.

Discovery is an inventory, not authority. On ordinary submission capture owner's personal rules and selected project chain in Floret `TurnInput.Context`. Retry/Fork use chronological admitted input, not fresh settings. Isolated plugin conversations exclude personal rules. Current list supersedes older lists; respect authorized roots/worktree. Present root-to-target scope with AGENTS.md first, identical sibling bodies once. Report incomplete discovery/overflow; unrelated answers can proceed.

Targeted reads and pre-write discovery share a 48 KiB rule-body budget per tool batch; searches retain smaller discovery limits. Floret owns the final rendered request budget. A write with missing or revoked guidance defers the entire edit before filesystem effects. Model results identify applicable sources; Activity reports no mutation. When the provider returns tool calls, Flower credits intact admitted records and this execution's intact tool results in the deciding request, not previews or summaries. Later calls recheck source versions. A document lost after confirmed delivery can be sent again; a new delivery omitted before confirmation falls back to consecutive explicit pages from line one. That compatibility path proves pages were delivered, not simultaneous residency. Setting `REDEVEN_FLOWER_RULE_DELIVERY=explicit` in the service environment disables automatic mid-turn bodies for new executions. Unavailable sources block affected writes only. No saved patch is replayed. Change rules separately from governed files. Shell syntax is not interpreted; guidance never grants permissions. Public message details omit rule bodies.

[Agent Plugin skills](flower-agent-plugins.md) use installation-qualified selectors and current authority; they do not replace the base or add a loader. Managed context reports cwd/project/scratch/shell/roots/permissions, not endpoint IDs/device comparisons. Terminal runs locally; [environment skill](redeven-env-operations.md) owns configured targets and canonical follow-up refs. A card doesn't activate a skill. Base conclusions on observed content, distinguishing inference and unverified advice; reread only when missing output matters. Computer selection/help owns bounded script discovery, refs, images, coordinates and download handoff. Historical primitives still require current authority.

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

Tests cap the base at 2,000 bytes across permission/profile/allowlist combinations and inspect provider text without files. HTML accepts explicit fences or complete documents, not fragments. Opt-in `TestE2E_FlowerOutputChoice` copies config/secrets, verifies unchanged originals and checks requested artifacts/content/links with provider/turn/tool/file evidence, not counts alone. `TestE2E_FlowerEnvironmentContext` checks real scratch and same-target follow-up with synthetic CLI, not remote connection. Git (`282f5170020f`) retains run options and counts; skipped runs and synthetic receipts do not certify execution.
