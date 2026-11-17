---
type: Runtime Contract
title: Runtime terminal lifecycle
tags: [architecture, runtime, terminal, floeterm]
lifecycle: contract
reviewed_at: "2026-11-06"
---
# Summary

Floeterm owns PTY/Ghostty VT, geometry/controller epoch, input encoding, history/reset and atomic Presentation. `/_redeven_proxy/api/terminal/history-retention` is the product settings adapter: GET reads defaults or an authorized session; admin-only PUT persists and activates defaults; POST applies explicit limits to a session using its connection ID and transport generation.

# Contract

The runtime wraps `termgo.NewManager` so one terminal-go `SessionActor` owns each PTY, native Ghostty VT, canonical geometry, controller epoch, input encoding, semantic history, clear/reset, and atomic Presentation.

Overflow fixtures may exceed the 8 MiB ring-buffer cap; they must recover the retained tail, preserve the stable renderer geometry after focus, and accept subsequent PTY input.

## Terminal startup and warmup
Env App hydrates one terminal session catalog after protocol connection, environment readiness, and process permission. The catalog owns canonical session metadata, notification convergence, connection epoch, permission clearing, stale-on-disconnect state, and bounded early latest values.

Diagnostics retain aggregate phase and field-presence facts only and never record session identifiers, paths, remote identity, commands, or terminal content.

## Attachment recovery presentation
The product adapter classifies explicit protocol disconnect/cancellation and published session closed/going-away/liveness/timeout errors as recoverable attachment exits. The existing bounded attachment retry preserves the terminal view and PTY identity without replaying input. Product interaction queues capture the current attachment epoch; pending input and late failures from a replaced attachment cannot affect the recovered session. Session-not-found closes the corresponding view; unclassified, rejected-stream, permission and protocol failures stay blocking and cancel pending retries. Floeterm remains the live attachment, geometry and controller owner.

## Native history budgets
Runtime persists `terminal_history_retention` with nullable `max_lines`/`max_bytes` safe nonnegative integers and applies those defaults before terminal readiness. Published terminal-go owns validation, native limit application, pruning, snapshot invalidation and atomic Presentation. Defaults affect only subsequently created sessions; existing sessions are never silently reconfigured.

Session application reuses shell/container permission and ownership checks, is principal-bound, does not transfer controller ownership, and rejects stale attachments. Limits preserve process, live screen, geometry and content epoch, while invalidating historical snapshots through the upstream history epoch. No local implementation of terminal retention or RPC retry is introduced.

Production initializes shell integration through published Floeterm directory injection at StateDir/cache/terminal/shell-init. Terminal state and group/view records remain under apps/terminal; no production initialization path derives from launcher cwd or the OS-wide cache.

# Boundaries

Terminal lifecycle depends on the published Floeterm and Flowersec interfaces. Redeven must not parse terminal bytes, keep another history, replay raw output, add browser VT/WASM fallbacks, or introduce a second attachment or controller owner. History and diagnostics remain observational and never become admission limits.

# Evidence

- `redeven:internal/terminal/manager.go:14` - Source.
- `redeven:internal/terminal/semantic_history_rpc_test.go` - Tests.
