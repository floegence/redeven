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

`internal/ai/prompt_builder.go` owns the base prompt. Focus replies on the request; explain setup only when needed. No greeting/identity templates or separate social/creative prompt.

The base describes [inline HTML preview](../ui/flower-inline-media.md) support and
absolute-path Markdown link syntax, including angle brackets for spaces and
parentheses. It supplies no report examples, default artifact requirement,
task-category output policy or general tool-order preference. Existing authorized
file previews own opening; references do not grant file access.

[Task-file context](flower-task-files.md) describes actual scratch paths,
environment variables, retention, cleanup and Fork ownership. It does not assign
a final output destination. Tool descriptions own operation inputs, effects and
constraints. `file_present` exposes an existing authorized regular file in the
task file list; it neither creates files nor imposes a task completion step.

[Work profiles](../architecture/flower-work-profiles.md) retain actual required
domain results and submission interfaces. Optional results do not acquire a
policy limiting artifacts to explicit user requests.

Rule discovery respects authorized roots and Git worktrees. The inventory is a managed fact, not an instruction. On ordinary user submission, Flower captures the owner's personal rules and the selected project chain in Floret's published `TurnInput.Context`. The chronological source is the admitted input, including on Retry and Fork, not a reread of personal settings. Isolated plugin conversations do not receive personal rules. The current turn's list supersedes older lists. Root-to-target sources name their scope, with `AGENTS.md` first and matching sibling bodies rendered once. Incomplete discovery and context overflow are explicit; an unreadable individual source does not prevent an unrelated answer.

Targeted reads and pre-write discovery share a 48 KiB rule-body budget per tool batch; searches retain smaller discovery limits. Floret owns the final rendered request budget. A write with missing or revoked guidance defers the entire edit before filesystem effects. Model results identify applicable sources; Activity reports no mutation. When the provider returns tool calls, Flower credits intact admitted records and this execution's intact tool results in the deciding request, not previews or summaries. Later calls recheck source versions. A document lost after confirmed delivery can be sent again; a new delivery omitted before confirmation falls back to consecutive explicit pages from line one. That compatibility path proves pages were delivered, not simultaneous residency. Setting `REDEVEN_FLOWER_RULE_DELIVERY=explicit` in the service environment disables automatic mid-turn bodies for new executions. Unavailable sources block affected writes only. No saved patch is replayed. Change rules separately from governed files. Shell syntax is not interpreted; guidance never grants permissions. Public message details omit rule bodies.

[Agent Plugin skills](flower-agent-plugins.md) join the existing skill catalog with installation-qualified selectors and current-authority checks. Packages do not rewrite the base system prompt or install a separate rule loader.

Managed context supplies cwd/project/scratch/shell/roots/permissions, without device comparisons or endpoint IDs. Terminal describes local execution; configured targets belong to the [environment skill](redeven-env-operations.md). Cards carry target identity/facts, not automatic activation or instructions. Standard skill reads load guidance; canonical references retain targets across follow-ups.

Conclusion requires observed content. Read further only when incomplete output matters; sufficient evidence needs no extra read. Distinguish fact, inference and advice. No prescribed workflow or output form.

Default computer discovery still has three entry points with bounded loops/conditions/multipage operations. Selection/help owns signatures, snapshot, document refs, image output, backend coordinates and download handoff. Historical primitives remain executable under current authority.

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
