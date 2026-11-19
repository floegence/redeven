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

Use receipts and saved bytes, not dispatch/focus. `REDEVEN_TEST_DESKTOP_COMPONENT_STATE` selects owned published resources. Missing fonts neither invalidate bytes nor qualify glyphs. `TestInstalledDesktopApplicationTransport` covers save, clipboard failure, manager/helper continuity, read-only rejection and >40 s first-window waits.

Exercise [platform lifecycle](../architecture/host-application-behavior.md): same-process reuse (including a 48 s wait), exact picker/window identity, native dialogs, unreadable vs. closed surfaces, canceled/stale quit, reconnect, successor input revocation and helper failure distinct from app exit. Verify clipboard and input effects without replay, and preserve native macOS authority.

Shared canvas changes need first-frame, toolbar, reconnect/stale-target and actual input tests. Cover fixed bar, resizable content, 320/390/1000 px popovers, keyboard and close/quit/dismissal. `test:host-application-browser` covers three engines, not physical touch or OS IME; consent and canceled save remain authoritative.

# Boundaries

[Performance](host-application-performance.md) and [setup](host-application-setup.md) own budgets/preparation. Record deployed Runtime/companion/helper/readiness separately from release. Translated userspaces certify no kernel/security/GPU/login behavior; native timings exclude unmeasured viewer/decode. Own/clean fixture state without fabricating readiness.

# Evidence

Native 0.1.2–0.6.2 qualified named Xpra pixels/input (Ubuntu 22.04/Orange, Debian 13, Fedora 43/openSUSE, Alpine 3.23) and disposable AppKit on macOS 26.5.2 with existing grants. Arch used translated userspace; Alma/Rocky 9 covered GIO/isolated X11 only.

Published 0.21.0 (release 36353860373, qualification 36352416815): immutable `qualification/desktop_compatibility` records strict Snap Firefox, Flatpak GTK/KWrite, signed DEB/RPM including SELinux Enforcing, AppImage/classic Snap and software-rendered KVM. Exact input/save/reconnect passed; KWrite `--new` exit 1 remains failed. `check_host_application_{input,lifecycle}.mjs`, native Python/Swift fixtures and Git retain the checks and full matrix. Controlled browser streams do not certify native capture.
