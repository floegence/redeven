---
type: Interaction Contract
title: Host application viewing, display and resource lifetime
tags: [applications, ui, desktop, runtime]
lifecycle: contract
reviewed_at: "2026-11-04"
---
# Summary

Runtime and native events supply app facts. Bootstrap and SDK own viewing, geometry and immutable assets. Automatic, Clarity first, Motion first and Save data survive reload. Reselection, theme and locale preserve sessions. See [budgets](../operations/host-application-performance.md).

# Contract

## Viewer state

Use [Flowersec](graphical-window-transport.md) for state, pixels and input. Reserve tab on click, admit exact app and deduplicate retries on host. Pending tab close cannot kill uncertain launch. Browser requires neither Desktop nor Node. Exit before first window fails launch. Live processes may wait indefinitely. Only confirmed closure dismisses viewers. Runtime restart loses bounded terminal records. Reopen expired routes from library.

## Picture settings ownership

Only Settings → Applications & Desktop writes user `config.json` `host_application_picture`. Serialize no-store reads. Abort on pagehide and retain confirmed mode, resolution and FPS on error. No viewer import. Verify browser source, origin and path or Desktop IPC window, frame, bootstrap and existing Env window. Never start Runtime from Settings navigation.

## Display and native streams

### Display

Published compositor bounds Wayland/Xwayland families/popups and handles geometry/resize. Xpra uses selected v20/v21 client. Native chrome moves, maximizes and minimizes primary window. Lost paint, transport or requested close cannot prove closure. Clarity requests source density. HTTPS and quality cannot recover missing detail. Respect [trust](../security/local-ui-network-exposure.md#certificates). Never issue/trust certs, switch protocol, restart Runtime or downgrade TLS.

### Native streams

Native SDK owns capture, regions, encoding, composition and cursors. Keep PNG alpha, bounds and hotspot, longest edge ≤24 CSS px without enlargement. macOS retains system cursor. New shares use current resources with same app identity. Require current composed pixels for input/ACK.

## Resources and compatibility


### Resources

Pin Floe document, assets, digests and capabilities to authorized Xpra share. Pre-client inherits Flowersec constructor. Retirement revokes only its lookup. Combined Linux uses SDK canvas, frames, input and cursor. Reconnect compatible viewers. Prepare/Retry missing, corrupt or unsupported assets. Explain logical density below protocol 2. Reject unsupported controls while retaining picture. Save, quit and reopen for incompatible modules. Picture settings affect attachment only. Decoder and components share SDK.

# Boundaries

Honor app minima, OS shortcuts, inaccessible windows and browser dismissal limits. Digest actual names/bytes, adapters and transformed worker URLs. Accept only active share origins. No legacy HTTP fallback. [Applications](host-applications.md) own admission/termination and [input](host-application-input.md) owns delivery. Geometry and asset notices prove neither exit nor paint.

# Evidence

- `internal/codeapp/appserver/host_application_viewer/` covers reconciliation, first frame, terminal and geometry.
- `internal/envapp/ui_src/src/ui/services/hostApplicationViewer.test.ts` and `macHostApplicationViewer.test.ts` cover events, stale callbacks, first pixels, gestures and reconnect.
- `internal/codeapp/appserver/host_applications_test.go` covers localized launch, owner checks, terminal snapshots and state routes.
