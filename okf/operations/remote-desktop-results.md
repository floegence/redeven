---
type: Acceptance Record
title: Remote desktop product, reconnect and physical-device evidence
tags: [desktop, linux, macos, validation, performance]
lifecycle: retained_history
reviewed_at: "2026-11-04"
retention_reason: "Keeps historical product failures and platform qualification limits distinct from later repairs."
---
# Summary

Keep separate records for office, reconnect, physical lock and capture format. Retain failed latency, frame, authority and setup trials in Git or private reports with source and hardware IDs. Exclude physical IME, acoustic output, photons, hotplug and parity claims.

# Contract

[Viewer](../architecture/remote-desktop-viewer.md), [media](../architecture/remote-desktop-media.md) and [SSH](../architecture/remote-desktop-ssh-deployment.md) require fresh paint after generation/mode/lock/decode changes. Receipts prove neither pixels nor exit. Preserve embedded Mac/Wayland cursors, explicit consent, display settings, units and records. Clean owned resources only.

# Evidence

- Native 0.22.6–7 passed Mac/X11 office/recovery with FPS, input, keyframe and reconnect failures. Wayland needed fresh Portal. 0.22.10/Floe 0.81.6 improved X11 tails after NVENC SPS failure.
- 0.22.32–34 passed udesk26/Orange lock/input. Receipt, cursor and DRM tails and cursor gain unresolved. AFBC retained strict grants. October 11 covered ten Desktop/Env reconnects and wrong-password lock. Black-lock/IME/Orange incomplete.
- 0.22.37 hit MPP setup, idle and SSH failures. October 17 (`7230cf1ae`, native 0.23.3/Swift 0.22.27) proved named pixels/input only. Portal 0.23.4 followed failures without audio, latency or first TCC qualification.

# Boundaries

No universal GPU, zero-copy or WAN claims. See task-evidence/remote-desktop-20261001, published DRM/login runners and redeven-desktop-platform-reacceptance-20261016.
