---
type: Operations Guide
title: Prepare Linux hosts for native applications
tags: [runtime, applications, linux, installation]
lifecycle: active_evidence
reviewed_at: "2026-11-01"
---
# Summary

Floe Native Apps prepares managed Wayland/Xwayland; Desktop may transfer verified offline archives. No monitor/full desktop is needed. Snap/Flatpak require installed services; missing prerequisites get guidance, never automatic security changes. Refresh after explicit admin preparation.

# Contract

Optional system Xpra is an explicitly selected X11 path, never a fallback from combined-backend failure. Administrators own privileged installation/policy; [preparation](../architecture/host-applications.md#preparation) owns the default managed stack.

Use official x86_64 Arch repositories/full upgrades, [upstream Xpra repositories](https://github.com/Xpra-org/xpra/tree/master/packaging/repos) on x86_64 Enterprise Linux 9, and matching Alpine 3.23 main/community. Install `xterm` as the optional test app. A dynamic GNU Runtime can report not-found despite existing bytes; see [runtime dependencies](../architecture/runtime-transport-dependencies.md#transport-composition).

Prefer signed xpra-html5 v20/v21; verify new majors with the adapter, Redeven's account/PATH and actual input/reconnect/app-initiated closure. macOS 13+ uses its packaged helper.

# Boundaries

These administrator commands apply to the optional system Xpra path, not automatic Runtime actions. Package names alone cannot establish readiness. Missing combined components or package services remain explicit launch/preparation failures.

# Evidence

- `internal/hostapps/dependencies.go`: executable, Python, server and client checks.
- `internal/hostapps/manager_test.go`: opt-in installed-stack checks.
