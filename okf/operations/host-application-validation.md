---
type: Validation Guide
title: Host application qualification methods and platform evidence
tags: [runtime, applications, linux, validation]
lifecycle: active_evidence
reviewed_at: "2026-11-04"
---
# Summary

Qualify process/window lifecycle, decoded picture and actual application effects independently. Published dependencies, saved bytes, original failures and exact platform scope are required. Userspace/package fixtures do not certify host policy, physical pointers, OS IME, arbitrary applications or hardware graphics.

# Contract

Use app receipts/exact saved bytes, not dispatch/focus. `REDEVEN_TEST_DESKTOP_COMPONENT_STATE` selects owned published resources. Missing fonts neither invalidate bytes nor qualify glyphs. TestInstalledDesktopApplicationTransport covers real save, invalid-clipboard dependent-input cancellation, manager/helper continuity, read-only rejection and >40s first-window waits.

Qualify the [platform contract](../architecture/host-application-behavior.md): same-process reuse (including 48s first-window wait), literal picker identities, canceled close/quit, unreadable-versus-closed surfaces, native dialog pixels, stale whole-set quit rejection, successor input revocation/held-key release, reconnect credentials/buffer retirement, helper failure distinct from app exit and unknown foreground without replay. Confirmed last-window closure alone ends viewers; missing decoder negotiates same-process images. Clipboard precedes paste; no stale selection/replayed text/composition after scroll. macOS retains native authority.

Shared canvas changes need first frame/toolbar/reconnect/stale target and actual input tests. Toolbar acceptance covers fixed bar/resizable content, 320/390/1000px popovers, keyboard, distinct close/quit and late dismissal. Run `pnpm --dir internal/envapp/ui_src test:host-application-browser` for three-engine pointer/appearance; synthetic touch/composition proves no physical pointer/IME. System consent and canceled save remain authoritative.

# Boundaries

[Performance](host-application-performance.md) and [setup](host-application-setup.md) own budgets/preparation. Record deployed Runtime/companion/helper/readiness separately from release. Translated userspaces certify no kernel/security/GPU/login behavior; native timings exclude unmeasured viewer/decode. Own/clean fixture state without fabricating readiness.

# Evidence

Historical native0.1.2–0.6.2 qualified named Ubuntu/Debian Xpra pixels/input and disposable Mac interaction/reconnect, not universal pointer/IME. Xpra matrix retains Ubuntu22.04/Orange, Debian13, Fedora43/openSUSE, Alpine3.23; Arch was translated, Alma/Rocky9 only GIO/isolated X11. macOS26.5.2 used existing grants and disposable AppKit; arbitrary apps remain unqualified.

Published0.21.0 (`a7f3b76a2a9dd64ba13b303c24d7bed645b33441`, release36353860373, qualification36352416815) retains immutable `qualification/desktop_compatibility`: strict Snap Firefox, Flatpak GTK/KWrite, original signed DEB/RPM (including SELinux Enforcing), mounted NotepadNext AppImage/classic Snap Emacs and disposable KVM desktop sessions. Exact input/save/reconnect passed; invalid KWrite --new exit1 remains failed. Software-rendered KVM is no physical-GPU proof. Product repetitions used Chromium/Firefox/WebKit and actual Chrome/Firefox streams. Installed/input/package suites, `check_host_application_{input,lifecycle}.mjs`, native Python and nativeHostApplication.swift retain receipts. Git preserves hashes/full matrix/adverse trials; controlled streams are not native-capture certification.
