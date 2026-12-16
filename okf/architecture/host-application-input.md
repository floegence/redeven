---
type: Interaction Contract
title: Host application keyboard, pointer and composition
tags: [applications, input, linux, macos, desktop]
lifecycle: contract
reviewed_at: "2026-11-04"
---
# Summary

Published Floe controllers own keys, composition and gestures. Bind each viewer to its painted window generation. Both motion paths share target checks, microtask coalescing, flush and cancellation. Platform adapters cannot install duplicate raw listeners.

# Contract

## Keyboard and composition
- Use published remote-input/CSS. Flush pointer before keys, text or clipboard. One clipboard handler per backend prevents IME duplication.
- Linux uses authenticated helper transport with one gesture/composition owner. Browser/OS normalizes clipboard. Preserve confirmed Unicode bytes.
- Upstream owns Xpra capability, private environment, commit-only XIM, toolkit adapters, prepared client and scheduler. Old preparation alone cannot reject viewing, replace modules or kill apps.
- macOS declares `input_version: 1` without global source changes. Recapture may retain same-window focus. Await decoded replacement before input.

## Pointer gestures
### Gestures and event ownership
Touch starts pending without remote press. Leaving the document cancels.

### Scroll and lifecycle
Swipe up/left reveals content below/right. Keep controller, feedback and remainder per viewer. Native Linux sends fractional CSS pixels directly. Gesture release carries no remainder and leaves keys alone.

### Acceptance boundary
[Validation](../operations/host-application-validation.md#evidence) requires physical evidence for real soft keyboard and pinch.

# Boundaries

[Distinguish](../operations/host-application-validation.md#contract) simulated events, packets, app receipts and OS IME. Gestures end at window or connection generation change. Reopening cannot upgrade running pointer protocol.

# Evidence

- `go.mod` and `internal/envapp/ui_src/package-lock.json`: released upstream versions.
- `internal/hostapps/setup.go` and `linux.go`: capability, launch preparation and surviving-process boundaries.
