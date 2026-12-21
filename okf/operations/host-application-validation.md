---
type: Validation Guide
title: Host application qualification methods and platform evidence
tags: [runtime, applications, linux, validation]
lifecycle: active_evidence
reviewed_at: "2026-11-04"
---
# Summary

Qualify process/window lifecycle, decoded picture and actual application effects independently. Record published dependencies, saved bytes, failures and exact platform scope. Browser and package fixtures do not certify physical input, OS IME or hardware graphics.

# Contract

Select published resources via `REDEVEN_TEST_DESKTOP_COMPONENT_STATE`. Verify receipts and saved bytes. Missing fonts limit glyph claims. `TestInstalledDesktopApplicationTransport` covers save, clipboard failure, manager/helper continuity, read-only denial and >40 s first window.

Test [lifecycle](../architecture/host-application-behavior.md) including 48 s process reuse, exact picker/window, native dialogs, unreadable vs closed, canceled/stale quit, reconnect, successor input revocation and helper failure vs exit. Verify clipboard/input without replay. Respect macOS authority, consent and canceled saves.

`test:host-application-browser` covers three engines. Check shared canvas first frame, fixed toolbar, resize, reconnect/stale target, input/keyboard, close/quit/dismiss and 320/390/1000 px popovers.

# Boundaries

Check deployed Runtime/companion/helper readiness separately. Exclude kernel/security/GPU/login claims on translated userspaces and unmeasured viewer/decode from native timings. Clean fixtures. See [performance](host-application-performance.md) and [setup](host-application-setup.md).

# Evidence

Native 0.1.2–0.6.2 covered Xpra pixels/input on Ubuntu 22.04/Orange, Debian 13, Fedora 43/openSUSE and Alpine 3.23 plus AppKit on macOS 26.5.2 with existing grants. Arch used translation, Alma/Rocky 9 only GIO/isolated X11.

0.21.0 release 36353860373, qualification 36352416815 (`qualification/desktop_compatibility`) covered strict Snap Firefox, Flatpak GTK/KWrite, signed DEB/RPM with SELinux Enforcing, AppImage/classic Snap and software KVM. Input/save/reconnect passed. KWrite `--new` failed (exit 1). See `check_host_application_{input,lifecycle}.mjs`, Python/Swift fixtures and Git.
