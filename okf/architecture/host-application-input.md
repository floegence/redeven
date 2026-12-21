---
type: Interaction Contract
title: Host application keyboard, pointer and composition
tags: [applications, input, linux, macos, desktop]
lifecycle: contract
reviewed_at: "2026-11-04"
---
# Summary

Published Floe controllers own keys, composition and gestures. Bind viewers to painted window generation. Both motion paths share target checks, microtask coalescing, flush and cancellation. Never duplicate raw listeners. Flush pointer before keys, text or clipboard.

# Contract

## Keyboard and composition
- Use published remote-input/CSS and one clipboard handler per backend to avoid duplicate IME.
- Linux authenticates helper transport with one gesture/composition owner. Browser/OS normalizes clipboard. Keep confirmed Unicode bytes.
- Upstream owns Xpra capability, private env, commit-only XIM, toolkit adapters, client and scheduler. Old preparation alone cannot block viewing, replace modules or kill apps.
- macOS declares `input_version: 1` without global source changes. Recapture may keep same-window focus. Await replacement decode before input.

## Pointer gestures
### Gestures and event ownership
Touch starts pending without remote press. Document exit cancels.

### Scroll and lifecycle
Swipe up/left reveals below/right. Isolate controller, feedback and remainder per viewer. Native Linux sends fractional CSS px. Release clears remainder only.

### Acceptance boundary
[Validation](../operations/host-application-validation.md#evidence) requires physical soft keyboard and pinch evidence.

# Boundaries

[Distinguish](../operations/host-application-validation.md#contract) simulations, packets, app receipts and OS IME. Window/connection generation change ends gestures. Reopen cannot upgrade live pointer protocol.

# Evidence

- `go.mod` and `internal/envapp/ui_src/package-lock.json` pin releases.
- `internal/hostapps/setup.go` and `linux.go` cover capability, launch and surviving processes.
