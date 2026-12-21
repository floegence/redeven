---
type: AI Operation Contract
title: Redeven environment operations
tags: [ai, flower, cli, desktop, runtime]
lifecycle: contract
reviewed_at: "2026-11-17"
---
# Summary

Manage Environment lifecycle with product operations and `redeven-environment` guidance outside the global prompt. Never infer container, SSH, systemd, launchctl or process commands. Ordinary files and shells stay local. Cards supply identity and facts only.

# Contract

## Mechanism
Load `skill_use` for configured Environments. Discover as needed. Retain selected CLI target until replaced. No local diagnostic fallback.

`redeven env` returns agent envelopes for status, diagnostics and lifecycle plans. Reject missing/incompatible bundles without binary fallback. Report password SSH, containers, provider, Gateway and external Local UI as structured unsupported/unavailable.

# Boundaries

Sanitize `redeven env` and `redeven targets exec` for Redi/automation. Require JSON `target_id` and `execution_location`. Claim remote effects only with product provenance such as `execution_location=ssh_target`. Report by Environment name. Expose IDs only to disambiguate or diagnose failures.

# Evidence

- `redeven:cmd/redeven/env.go:13` - CLI.
- [Environment skill](../../internal/ai/system_skills/redeven-environment/SKILL.md)
- [Provider and follow-up](../../internal/ai/flower_environment_context_integration_test.go)
