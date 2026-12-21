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

Follow [managed preparation](../architecture/host-applications.md#preparation). Only admins enable optional X11 system Xpra. Show combined failures.

Use official x86_64 Arch full upgrades, [Xpra repositories](https://github.com/Xpra-org/xpra/tree/master/packaging/repos) on x86_64 Enterprise Linux 9 or matching Alpine 3.23 main/community. Test with `xterm`. For present but “missing” GNU binaries check [runtime dependencies](../architecture/runtime-transport-dependencies.md#transport-composition).

# Boundaries

Prefer signed xpra-html5 v20/v21. Test new majors with adapter, Redeven account/PATH, actual input, reconnect and app-initiated close. macOS 13+ uses packaged helper.

# Evidence

- `internal/hostapps/dependencies.go` checks executable, Python, server and client.
- `internal/hostapps/manager_test.go` tests installed stack on request.
