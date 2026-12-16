---
type: Architecture Contract
title: Flower browser source ownership
tags: [architecture, browser, flower, privacy]
lifecycle: contract
reviewed_at: "2026-11-02"
---
# Summary

Runtime authorizes targets; source Host owns CDP/extension adapters. Each page has one debugger/input order; opener ancestry stays private. Source loss retires affected bindings only; unknown effects never replay or create replacement authority. Runtime discovers supported Chrome and Chromium installations by opaque installation ID.

# Contract

Bound and quote trace IDs against forged records and escapes in all handlers. Exclude page content and CDP payloads.

Only Go Runtime launches managed Chromium. Helpers attach by profile endpoint. [Lifecycle](../ai/computer-use-browser.md) owns passive discovery, gated Stop, idle release and identity-checked crash cleanup. Preserve logins and downloads.

# Boundaries

Gate private user input like Flower execution. Only explicit handback permits Flower inspection and resumption.

# Evidence

- `redeven:internal/ai/computer_runtime.go` - Source.
