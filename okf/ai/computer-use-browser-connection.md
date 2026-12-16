---
type: Product Interaction Contract
title: Guided personal browser connection
tags: [ai, browser-use, chrome, onboarding]
lifecycle: contract
reviewed_at: "2026-11-05"
---
# Summary

Desktop and Env App share browser connection guidance over ComputerUseRuntime and Floret interactions. Users confirm Chrome installation and initial binding; later sessions restore the same environment. Active failed operations retain connection_diagnostic:{phase:source_disconnected, reason} from their exact extension source lifetime.

# Contract

Open guidance from canonical assistance. Update unpacked extensions from the current visible folder with the same key, preserving profiles.

Retain `target_closed`, `canceled_by_user`, `replaced_with_devtools` and `debugger_detached` through script failures and both model encodings. Map unknown reasons to `source_disconnected`. Match retirement by client/tab/binding. Never infer actor or delivery. Keep confirmations and mark lost mutations unknown. No raw transport text, auto-reconnect, replay or extra store.

# Boundaries

Connection grants no site or tab authority. Preserve private pixels, Stop and unknown effects.

# Evidence

- `redeven:internal/ai/computer_extension_onboarding.go` - Source.
- `redeven:internal/ai/computer_extension_onboarding_test.go` - Tests.
