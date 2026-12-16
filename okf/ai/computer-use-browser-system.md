---
type: Runtime and Product Contract
title: Built-in browser Linux system preparation
tags: [runtime, browser, installation, linux, security]
lifecycle: contract
reviewed_at: "2026-11-01"
---
# Summary

Installation manager owns readiness; short approved Runtime transactions prepare Linux namespaces/dependencies. Preserve sandbox/global AppArmor and admit only catalog bytes at fixed root-owned paths. Neither `--no-sandbox`, global AppArmor changes nor exemptions for replaceable user-owned executables are permitted.

# Contract

## Readiness
Separate package status from `launch` status, reason and action. A bounded native `--version` probe detects missing libraries without opening pages. Keep unknown failures distinct.

## Explicit preparation
Use the shared controller for user-initiated `prepare_system` with enabled gate, operation ID, progress, cancellation and one-shot open. Runtime rechecks installed version and policy before readiness.

# Boundaries

Limit changes to the verified built-in version and matching policy. Preserve personal processes, profiles, logins, bookmarks and recoverable tabs.

# Evidence

- `redeven:internal/browserinstall/system_readiness.go` - Source.
