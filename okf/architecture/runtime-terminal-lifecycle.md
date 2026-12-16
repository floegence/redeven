---
type: Runtime Contract
title: Runtime terminal lifecycle
tags: [architecture, runtime, terminal, floeterm]
lifecycle: contract
reviewed_at: "2026-11-22"
---
# Summary

Floeterm owns PTY/Ghostty VT, geometry, controller epoch, input, history/reset and atomic Presentation. `/_redeven_proxy/api/terminal/history-retention` reads defaults or authorized sessions by GET. Admin PUT activates defaults. POST applies explicit limits by connection ID and transport generation.

# Contract

Use `termgo.NewManager` with one `SessionActor` per PTY. After 8 MiB ring overflow, fixtures must recover retained tail, keep focused geometry and accept input.

Metadata may set RGB foreground/background before activation, otherwise keep defaults. Only current controller may update later query defaults via `POST /_redeven_proxy/api/terminal/colors` with matching generation and epoch. Preserve process without input replay. Floeterm handles replies, live/history colored blanks and bold/faint glyphs.

## Terminal startup and warmup
After connection, readiness and process permission, hydrate one Env App catalog for metadata, notifications, connection epoch, permission clearing, disconnect staleness and bounded latest early values.

Log only aggregate phases and field presence. Exclude IDs, paths, remote identity, commands and content.

## Attachment recovery presentation
Retry explicit disconnect/cancel or published closed/going-away/liveness/timeout within bounds, preserving view and PTY without input replay. Fence errors/input by epoch. Not-found closes only that view. Unknown, stream rejection, permission or protocol errors block retries.

## Native history budgets
Persist `terminal_history_retention` before readiness. Nullable `max_lines` and `max_bytes` accept safe nonnegative integers for new sessions. Explicit application checks principal, shell/container authority and attachment freshness without transferring control. Terminal-go validates and prunes, advancing history epoch only. Preserve process, screen, geometry and content epoch. No local retention or RPC retry.

Use Floeterm injection at `StateDir/cache/terminal/shell-init` and records under `apps/terminal`, independently of launcher cwd or OS cache.

# Boundaries

Use published Floeterm and Flowersec. Never parse, retain or replay raw output, add browser VT/WASM fallbacks or duplicate attachment/control. History and diagnostics grant no admission authority.

# Evidence

- `redeven:internal/terminal/manager.go:14` - Source.
- `redeven:internal/terminal/semantic_history_rpc_test.go` - Tests.
