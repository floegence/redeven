---
type: Runtime Contract
title: Runtime startup presentation
tags: [architecture, runtime, startup, desktop]
lifecycle: contract
reviewed_at: "2026-11-01"
---
# Summary

`redeven run` renders terminal output and public events from one lifecycle snapshot. A separate one-shot private Desktop report carries attach data and stable recovery codes for opening the local Env App. Original errors appear only in technical details. Never scrape terminal output.

# Contract

## Mechanism
Parse `--mode`, `--local-ui-bind`, `--startup-report-file` and `--presentation`. For ready/attached, validate `local_ui_bridge_url` and canonical 256-bit `local_ui_bridge_token` before atomic write. Keep public `local_ui_url(s)` separate.

# Boundaries

Desktop uses machine readiness and the private report. Exclude public automation and command-line secret flags.

# Evidence

- `redeven:cmd/redeven/main.go:222` - Source.
