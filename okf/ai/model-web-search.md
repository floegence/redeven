---
type: AI Capability Contract
title: Model web search
tags: [ai, models, search, providers]
lifecycle: contract
reviewed_at: "2026-10-22"
---
# Summary

Redeven resolves provider/model preferences once for settings and turns. The final advertised tool set determines the prompt and wire request. Floret v7.40.2 checks hosted events against frozen requests. Fail undeclared execution due to uncertain remote effects.

# Contract

Enable provider and model switches. Set `web_search.enabled` and `source` (`native` or `brave`).

Expose only reviewed diagnostic fields or safe typed classifications.

# Boundaries

[Directory](model-directory-and-selection.md) owns inventory and selection. [Provider configuration](../ui/flower-provider-configuration.md#provider-configuration) owns keyboard/touch controls.

# Evidence

- redeven:internal/config/ai_web_search.go
- redeven:internal/config/ai_web_search_controls_test.go
