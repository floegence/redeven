---
type: Runtime and Product Contract
title: Built-in browser Linux system preparation
tags: [runtime, browser, installation, linux, security]
lifecycle: contract
reviewed_at: "2026-11-01"
---
# Summary

Installation manager owns readiness. Short approved Runtime transactions prepare Linux namespaces/dependencies using catalog bytes at fixed root-owned paths. Forbid `--no-sandbox`, global AppArmor changes and exemptions for replaceable user executables.

# Contract

## Readiness
Report package and `launch` status, reason and action separately. Probe `--version` with a deadline and no pages. Distinguish missing libraries from unknown failures.

## Explicit preparation
Gate user `prepare_system` via shared controller with enabled check, operation ID, progress, cancellation and one-shot open. Recheck installed version and policy before readiness.

# Boundaries

Change only verified built-in version and matching policy. Preserve personal processes, profiles, logins, bookmarks and recoverable tabs.

# Evidence

- `redeven:internal/browserinstall/system_readiness.go` - Source.
