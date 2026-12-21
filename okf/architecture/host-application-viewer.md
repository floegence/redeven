---
type: Interaction Contract
title: Host application viewing, display and resource lifetime
tags: [applications, ui, desktop, runtime]
lifecycle: contract
reviewed_at: "2026-11-04"
---
# Summary

Runtime and native events supply app facts. Bootstrap and SDK own viewing, geometry and assets. Retain Automatic, Clarity first, Motion first and Save data on reload. Reselection, theme and locale preserve sessions. See [budgets](../operations/host-application-performance.md).

# Contract

## Viewer state

Use [Flowersec](graphical-window-transport.md) for state, pixels and input. On click reserve tab. Host admits exact app and deduplicates retries. Tab closure leaves uncertain launches alone. Browser needs no Desktop or Node. Dismiss only on confirmed closure. Restart loses bounded terminal records. Reopen expired routes from library.

## Picture settings ownership

Only Settings → Applications & Desktop writes `host_application_picture` in user `config.json`. Serialize no-store reads, abort on pagehide and keep mode/resolution/FPS on error. No viewer import. Verify browser source/origin/path or Desktop IPC window/frame/bootstrap and existing Env window. Never start Runtime.

## Display and native streams

### Display

Published compositor bounds and resizes Wayland/Xwayland families/popups. Select Xpra v20/v21 client. Native chrome moves, maximizes and minimizes primary. Clarity requests source density. HTTPS/quality cannot restore detail. Respect [trust](../security/local-ui-network-exposure.md#certificates). Never issue/trust certs, switch protocol, restart Runtime or downgrade TLS.

### Native streams

SDK owns capture, regions, encoding, composition and cursors. Preserve PNG alpha, bounds and hotspot. Cap at 24 CSS px without enlargement. Keep macOS cursor. Refresh resources per share under same app ID. Require current pixels for input/ACK.

## Resources and compatibility

### Resources

Pin Floe document, assets, digests and capabilities per authorized Xpra share. Pre-client inherits Flowersec constructor. Retirement revokes only its lookup. Combined Linux shares SDK across decoder, canvas, frames, input and cursor. Reconnect compatible viewers. Prepare/Retry bad or missing assets. Explain logical density below protocol 2. Reject unsupported controls without losing picture. Save, quit and reopen for incompatible modules. Apply settings on attach only.

# Boundaries

Honor app minima, OS shortcuts, inaccessible windows and browser limits. Digest real names/bytes, adapters and transformed worker URLs. Require active share origins. No HTTP fallback. [Applications](host-applications.md) govern lifecycle, [input](host-application-input.md) delivery. Geometry/assets prove neither exit nor paint.

# Evidence

- `internal/codeapp/appserver/host_application_viewer/` checks frame state.
- `internal/envapp/ui_src/src/ui/services/hostApplicationViewer.test.ts` and `macHostApplicationViewer.test.ts` cover input and reconnect.
- `internal/codeapp/appserver/host_applications_test.go` checks launch and routes.
