---
type: AI Operation Contract
title: Redeven environment operations
tags: [ai, flower, cli, desktop, runtime]
lifecycle: contract
reviewed_at: "2026-11-17"
---
# Summary

Use product operations for Environment lifecycle. The standard redeven-environment skill owns guidance outside the global prompt. Never infer container, SSH, systemd, launchctl or process commands. Ordinary file and shell work stays local. Environment cards supply identity and facts only.

# Contract

## Mechanism
Load the skill via `skill_use` for configured Environments. Discover as needed and retain selected CLI target through follow-ups until replaced. No local diagnostic fallback.

`redeven env` exposes status, diagnostics and lifecycle plans via agent envelopes. Missing or incompatible bundles fail without system-binary fallback. Return structured unsupported/unavailable for password SSH, containers, provider, Gateway and external Local UI targets.

# Boundaries

Sanitize `redeven env` and `redeven targets exec` output for Flower and automation. Executions require `target_id` and `execution_location` in JSON. Claim remote execution only with product result provenance such as `execution_location=ssh_target`. Describe confirmed outcomes by Environment name, exposing internal IDs only for ambiguity or failure diagnosis.

# Evidence

- `redeven:cmd/redeven/env.go:13` - Source.
- [Environment skill](../../internal/ai/system_skills/redeven-environment/SKILL.md)
- [Provider boundary and follow-up regression](../../internal/ai/flower_environment_context_integration_test.go)
