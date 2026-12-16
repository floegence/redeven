---
type: Runtime Contract
title: Human remote desktop sessions
tags: [runtime, desktop, applications, security, media]
lifecycle: contract
reviewed_at: "2026-10-22"
---
# Summary

Redeven owns authorization/sessions/placement/audit; Floe Native Apps owns OS capture/input/codecs/playback and Linux acquisition/service. Share signed-in desktop without private replacement or policy changes. Disconnect preserves work; unavailable media revokes input until fresh frame.

# Contract

## Admission and ownership
Require authenticated ownership on every `/_redeven_proxy/api/remote-desktop` session and forward. Application launch and renderer claims confer no access.

Recheck under manager lock to fence requests predating revocation.

## Platform boundary
Runtime helper pins the exact remote Swift package on macOS.

Retry failed archives only at trusted sources, ending with official Alpine. Verify size and SHA-256 before atomic cache publication.

Renormalize capabilities after either takeover decision to exclude removed displays.

## Media and office interaction
Separate Flowersec control/media proxy streams share one attachment. Cancel retires selection and releases held keys. Lock screens prohibit text injection.

# Boundaries

Exclude Windows hosts, virtual desktops, implicit elevation, microphone/camera/printer redirection, WebRTC and new public ports.

[Desktop media](remote-desktop-media.md) owns latency, encoder selection and Wayland scheduling.

# Evidence

- `internal/remotedesktop/manager.go`, `internal/remotedesktop/attachment.go` and `internal/remotedesktop/socket_test.go`: ownership, paired attachment credentials, current-frame input and socket retirement.

- `internal/codeapp/appserver/remote_desktop.go` and `internal/codeapp/appserver/remote_desktop_test.go`: API/full-permission boundary, owner checks and private viewer bootstrap.

- `internal/remotedesktop/native_linux.go` and `internal/remotedesktop/service_linux_test.go`: privileged attachment selection, read-only status and no Portal fallback for an installed service.
