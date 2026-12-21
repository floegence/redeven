---
type: Product Interaction Contract
title: Guided personal browser connection
tags: [ai, browser-use, chrome, onboarding]
lifecycle: contract
reviewed_at: "2026-11-05"
---
# Summary

Desktop and Env App share ComputerUseRuntime and Floret guidance. Confirm Chrome installation and initial binding. Restore the same environment later. Match retirement by client/tab/binding. Keep connection_diagnostic:{phase:source_disconnected, reason} on active failures from that extension lifetime.

# Contract

Open canonical assistance. Update unpacked extensions in the visible folder with the same key and profiles.

Preserve `target_closed`, `canceled_by_user`, `replaced_with_devtools` or `debugger_detached` through scripts and both model encodings. Map others to `source_disconnected`. Retain confirmations and mark lost mutations unknown.

# Boundaries

Never infer actor, delivery or site/tab grants. Preserve private pixels and Stop. Exclude raw transport text, auto-reconnect, replay and extra stores.

# Evidence

- `redeven:internal/ai/computer_extension_onboarding.go` - Source.
- `redeven:internal/ai/computer_extension_onboarding_test.go` - Tests.
