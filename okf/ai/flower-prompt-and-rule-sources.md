---
type: AI Prompt Contract
title: Flower prompt and rule sources
tags: [ai, flower, prompts, context]
lifecycle: contract
reviewed_at: "2026-11-17"
---
# Summary

Every Flower run profile shares one host English base prompt defining assistant identity, resource boundaries and rendering syntax. The model chooses its workflow and output form from user intent and current context. Tool capabilities and runtime facts do not impose a general file-delivery workflow.

# Contract

`internal/ai/prompt_builder.go` is the sole source of the base system prompt.
Replies stay focused on the user's request; internal setup details are explained
only when needed for the task. This applies across tasks without special greeting
or identity-answer templates.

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

Project content beyond the automatic byte budget is marked for explicit `file_read` from line one. Structured reads and targeted directory searches discover nested sources. Before a structured write or multi-file patch, Flower checks every target's applicable sources; new, unreadable or changed documents prevent mutation. Complete paginated reads count only across consecutive lines, and do not unlock another write in the same tool batch. Shell syntax is not interpreted. Rules do not authorize tools, delegation or broader filesystem access. Message details project source, scope and delivery status without copying rule bodies into the timeline.

[Agent Plugin skills](flower-agent-plugins.md) join the existing skill catalog with installation-qualified selectors and current-authority checks. Packages do not rewrite the base system prompt or install a separate rule loader.

There is no separate social or creative prompt path.

Managed context supplies local working facts: cwd, explicit project, scratch
storage, shell, accessible roots and permissions. It does not compare the runtime
with the user's viewing device or inject a runtime endpoint identifier. The
terminal description defines local execution; configured-environment operations
belong to the discoverable [environment skill](redeven-env-operations.md).
Environment cards carry selected-target identity and observations. They do not
automatically activate or append the skill body. The standard skill reader owns
instruction loading, and canonical references retain the target across follow-ups.

Deterministic tests check the shared base across all 18 permission, profile and
allowlist combinations and bound it to 2,000 bytes. A Service integration test
checks the final provider request, available file tools, runtime lifecycle facts
and a text answer in the user-visible thread without generated files.
HTML qualification accepts both explicit preview fences and complete documents
in plain HTML fences, matching the existing renderer; source fragments remain code.

Synthetic receipts never execute proposed tools; the Service lane runs inside disposable state. Skipped paid runs are not new model qualification, and historical scores do not establish quality for this prompt.
The configured-provider lane copies configuration and credentials into private
temporary files before loading storage readers, so automatic migrations cannot
modify the source profile. Source bytes must remain unchanged after qualification.

The opt-in `TestE2E_FlowerOutputChoice` lane uses the configured DeepSeek profile
and isolated synthetic workspaces. It records complete turns, provider requests,
tool results and files for repeated supplied-data, source-research, open-ended,
HTML and Markdown requests, including a file follow-up. Explicit deliverables
check contents, task-list availability and actionable links. Other output forms
require trace review; file counts alone are not a quality verdict. Set
`REDEVEN_FLOWER_OUTPUT_CHOICE_E2E=1`, the existing prompt provider/source-state and
fresh report-directory variables, and `REDEVEN_FLOWER_PROMPT_REPEATS` (1–5).

Conclusions rely on content actually read;
running results, completion notices and truncated previews require further reads
only when needed for the task. Observations, inferences and unverified advice stay
distinct. Sufficient evidence needs no extra read. This adds no prescribed
workflow or output form and remains within the existing 2,000-byte budget.

Default discovery still has three computer entry points. Definitions allow loops,
conditions and multiple pages within the existing budget. Selection/help responses
own exact signatures, snapshot shape, document-bound refs, automatic image output,
backend-specific coordinates and download handoff. Historical primitive consumers
retain executable contracts under current permissions.

# Boundaries

Redeven owns Flower's product identity, output guidance and tool adaptation. Published Floret owns canonical interaction, approval, cancellation, context validation, Goal and recovery. These prompt rules add no upstream API, tool schema, storage migration, rule loader or parallel lifecycle.

# Evidence

- redeven:internal/ai/prompt_builder.go

- redeven:internal/ai/prompt_builder_tool_routing_test.go
- redeven:internal/ai/output_surface_integration_test.go
- redeven:internal/ai/output_choice_qualification_test.go
- redeven:internal/ai/flower_environment_context_integration_test.go
- redeven:internal/ai/environment_context_qualification_test.go
- [Evidence qualification](../../internal/ai/tool_evidence_qualification_test.go)
  checks running results, body-free completion notices, omitted previews and
  sufficient inline evidence. The configured-provider lane tests next-step
  behavior; [Service acceptance](../../internal/ai/tool_evidence_integration_test.go)
  verifies real dispatch and output retrieval separately.

Managed skill placement and offline relocation follow [storage ownership](../architecture/storage-ownership.md); shared `.agents/skills` remains an explicit external scope.

`TestE2E_FlowerEnvironmentContext` is an opt-in Service qualification using the
configured DeepSeek model with high reasoning and fresh conversations. It records
three identity answers, a greeting, an actual scratch-file read, selected-target
inspection, a follow-up and an unavailable replacement target. A synthetic CLI
returns target facts without executing target commands or connecting to machines.
Set `REDEVEN_FLOWER_ENVIRONMENT_E2E=1` with the existing source-state, provider and
fresh report-directory variables. Review recorded answers as well as automated
checks; this lane does not qualify a real remote connection.
