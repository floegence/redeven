---
type: Runtime Contract
title: CodeSpace system-browser access
tags: [desktop, codespace, security, browser]
lifecycle: contract
reviewed_at: "2026-11-01"
---
# Summary

Desktop resolves trusted Environment resource identity into short-lived loopback entry. Keep private Local UI `/cs/<id>`, credentials and raw gateway headers out of the browser. Runtime accepts this and built-in numeric-loopback origins only for presentation, never dialing.

# Contract

## Resource intent and route ownership
After startup Env App sends `mode: browser` and CodeSpace ID via built-in editor root-frame IPC.

## One-time entry and browser session
Only main mints entries from the gateway object. Strip browser cookies upstream and reserve their name against upstream writes. On OS-open failure close acquired gateway and route.

# Boundaries

Cookie grants the bound editor only. No upstream package, public listener, SSH forward, editor injection or Web Service authorization change.

# Evidence

- `redeven:internal/envapp/ui_src/src/ui/pages/EnvCodespacesPage.tsx` - Source.
