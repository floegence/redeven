---
type: Architecture Contract
title: Redi browser source ownership
tags: [architecture, browser, flower, privacy]
lifecycle: contract
reviewed_at: "2026-11-02"
---
# Summary

Runtime authorizes targets and discovers Chrome/Chromium by opaque installation ID. Source Host owns CDP/extension adapters. Give each page one debugger/input order. Keep opener ancestry private. Source loss retires only affected bindings. Unknown effects permit no replay or new authority.

# Contract

Bound and quote trace IDs in every handler to prevent forged records and escapes. Exclude page content and CDP payloads.

Only Go Runtime launches managed Chromium. Helpers attach via profile endpoint. [Lifecycle](../ai/computer-use-browser.md) owns passive discovery, gated Stop, idle release and identity-checked crash cleanup. Keep logins/downloads.

# Boundaries

Gate private input like Redi execution. Require explicit handback for Redi inspection/resumption.

# Evidence

- `redeven:internal/ai/computer_runtime.go` - Source.
