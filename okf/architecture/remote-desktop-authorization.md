---
type: Runtime Contract
title: Persistent remote desktop sharing approval
tags: [desktop, runtime, authorization, wayland]
lifecycle: contract
reviewed_at: "2026-11-08"
---
# Summary

Redeven manages sharing preferences and reset. Floe Native Apps owns OS consent and private recovery. [Feature access](host-applications.md#feature-access) is independent of both. User Portal sharing and SSH system-service deployment use separate authorization paths.

# Contract

- `remote_desktop.unattended` governs creation and connection without renderer override. Audit action/outcome only. Pause/remove bars admission and revokes desktop sessions, preserving applications and shared grants. Removal clears preferences. Reads cannot reactivate.
- Separate readiness (`ready`, `locked`, `session_unavailable`) from approval. `unsupported` allows temporary use, `needs_consent` lacks credentials, `saved` allows attempts, `restoring` waits, `revoked` needs OS proof and `unknown` permits fresh requests.
- Upstream validates credential-directory/file owner, restrictive modes, regular-file type, schema and bounded content. Retain uncertain single-use credentials without indefinite replay.
- SSH status and creation require installed service. No Portal fallback after preparation/auth failure. Keep local Portal and macOS flows separate.

# Boundaries

Reuse grants no startup, install, elevation, unlock or login. [Sessions](remote-desktop.md) revoke input, clipboard, audio and paint on closure or invalid media across generations.

# Evidence

- `internal/config/config.go` and `internal/config/remote_desktop_test.go`: effective migration and explicit opt-out.

- `internal/codeapp/appserver/remote_desktop.go` and `internal/codeapp/appserver/remote_desktop_test.go`: settings persistence, policy response and full permission.
