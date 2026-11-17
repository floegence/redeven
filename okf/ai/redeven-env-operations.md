---
type: AI Operation Contract
title: Redeven environment operations
tags: [ai, flower, cli, desktop, runtime]
lifecycle: contract
reviewed_at: "2026-11-17"
---
# Summary

Environment lifecycle goes through Redeven product operations, never guessed container/SSH/systemd/launchctl/process commands. Flower receives this rule from the standard redeven-environment skill; do not embed a second environment workflow into the global prompt.

Ordinary files and shell commands use the local working environment. Tasks
directed at configured environments load the skill through `skill_use`, discover
targets when needed, and use the selected target for CLI operations. Follow-ups
retain that target until a new selection replaces it. Unavailable targets never
fall back to a local diagnostic. Environment cards provide facts and identity,
without copying the skill instructions into each submission.

# Contract

## Mechanism
The `redeven env` CLI surface exposes machine-readable environment status, diagnostics, and lifecycle operation plans through the shared agent protocol envelope. A missing or version-mismatched bundle is a structured CLI failure and never falls back to an unrelated system `redeven` binary.

Password SSH targets, container placements, provider environments, Gateway environments, and external Local UI targets return structured unsupported or unavailable results instead of falling back to ad hoc low-level commands.

# Boundaries

`redeven env` and `redeven targets exec` output is sanitized for Flower and automation. Target execution JSON must include `target_id` and `execution_location` when execution occurs.

It can be used to invoke Redeven product commands, but it must not be described as remote execution unless the product command result itself contains target execution provenance such as `execution_location=ssh_target`.

Use confirmed results to explain outcomes in terms of the named environment.
Internal target and execution identifiers belong in user-facing answers only
when needed to disambiguate an operation or diagnose a failure.

# Evidence

- `redeven:cmd/redeven/env.go:13` - Source.
- [Environment skill](../../internal/ai/system_skills/redeven-environment/SKILL.md)
- [Provider boundary and follow-up regression](../../internal/ai/flower_environment_context_integration_test.go)
