---
type: Runtime Contract
title: Runtime terminal lifecycle
tags: [architecture, runtime, terminal, floeterm]
lifecycle: contract
reviewed_at: "2026-11-22"
---
# Summary

Floeterm owns PTY/Ghostty VT, geometry/controller epoch, input encoding, history/reset and atomic Presentation. `/_redeven_proxy/api/terminal/history-retention` is the product settings adapter: GET reads defaults or an authorized session; admin-only PUT persists and activates defaults; POST applies explicit limits to a session using its connection ID and transport generation.

# Contract

Runtime wraps `termgo.NewManager` with one `SessionActor` per PTY. Beyond the 8 MiB ring cap, fixtures must recover retained tail, preserve focused geometry and accept subsequent input.

Terminal stream metadata may supply effective RGB foreground and background before activation. Missing or unsupported colors leave the Floeterm defaults intact. Only the current controller can change those defaults for later application queries through `POST /_redeven_proxy/api/terminal/colors`, bound to the attachment generation and controller epoch. Theme updates never restart a process or replay terminal input. Floeterm owns native query replies, colored blank cells in live and history frames, and bold/faint glyph rendering.

## Terminal startup and warmup
Env App hydrates one terminal session catalog after protocol connection, environment readiness, and process permission. The catalog owns canonical session metadata, notification convergence, connection epoch, permission clearing, stale-on-disconnect state, and bounded early latest values.

Diagnostics retain aggregate phase and field-presence facts only and never record session identifiers, paths, remote identity, commands, or terminal content.

## Attachment recovery presentation
Bounded attachment retry handles explicit disconnect/cancel and published closed/going-away/liveness/timeout without replacing view/PTY or replaying input. Epochs fence stale input and errors. Not-found closes the exact view; unclassified, rejected-stream, permission and protocol errors block and cancel retry. Floeterm owns live attachment and controller.

## Native history budgets
Persist `terminal_history_retention` defaults before readiness: nullable `max_lines`/`max_bytes` safe nonnegative integers, only for new sessions. Explicit application uses existing shell/container authority, binds principal and rejects stale attachments without transferring control. Terminal-go validates/applies limits and prunes history, invalidating snapshots through the history epoch while preserving process/screen/geometry/content epoch. No local retention or RPC retry.

Production initializes shell integration through published Floeterm directory injection at StateDir/cache/terminal/shell-init. Terminal state and group/view records remain under apps/terminal; no production initialization path derives from launcher cwd or the OS-wide cache.

# Boundaries

Terminal lifecycle depends on the published Floeterm and Flowersec interfaces. Redeven must not parse terminal bytes, keep another history, replay raw output, add browser VT/WASM fallbacks, or introduce a second attachment or controller owner. History and diagnostics remain observational and never become admission limits.

# Evidence

- `redeven:internal/terminal/manager.go:14` - Source.
- `redeven:internal/terminal/semantic_history_rpc_test.go` - Tests.
