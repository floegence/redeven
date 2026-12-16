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

Check receipts and saved bytes. Select owned published resources via `REDEVEN_TEST_DESKTOP_COMPONENT_STATE`. Missing fonts limit glyph claims only. `TestInstalledDesktopApplicationTransport` covers save, clipboard failure, manager/helper continuity, read-only rejection and >40 s first window.

Exercise [lifecycle](../architecture/host-application-behavior.md) including 48 s same-process reuse, exact picker/window, native dialogs, unreadable vs closed surfaces, canceled/stale quit, reconnect, successor input revocation and helper failure vs exit. Verify clipboard/input effects without replay. Preserve macOS authority.

Test shared canvas first frame, fixed toolbar, resize, reconnect/stale target, input, keyboard, close/quit/dismiss and 320/390/1000 px popovers. `test:host-application-browser` covers three engines. Respect consent and canceled saves.

# Boundaries

[Performance](host-application-performance.md) owns budgets, [setup](host-application-setup.md) preparation. Verify deployed Runtime/companion/helper readiness separately. Exclude kernel/security/GPU/login claims on translated userspaces and unmeasured viewer/decode from native timings. Clean fixtures.

# Evidence

Native 0.1.2–0.6.2 qualified named Xpra pixels/input (Ubuntu 22.04/Orange, Debian 13, Fedora 43/openSUSE, Alpine 3.23) and disposable AppKit on macOS 26.5.2 with existing grants. Arch used translated userspace; Alma/Rocky 9 covered GIO/isolated X11 only.

Published 0.21.0 (release 36353860373, qualification 36352416815): immutable `qualification/desktop_compatibility` records strict Snap Firefox, Flatpak GTK/KWrite, signed DEB/RPM including SELinux Enforcing, AppImage/classic Snap and software-rendered KVM. Exact input/save/reconnect passed; KWrite `--new` exit 1 remains failed. `check_host_application_{input,lifecycle}.mjs`, native Python/Swift fixtures and Git retain the checks and full matrix. Controlled browser streams do not certify native capture.
