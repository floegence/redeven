---
type: Acceptance Record
title: Wayland capture qualification and unresolved limits
tags: [desktop, linux, wayland, validation, performance]
lifecycle: retained_history
reviewed_at: "2026-11-04"
retention_reason: "Preserves unresolved live GNOME failures and the limits of synthetic capture improvements."
---
# Summary

Separate live GNOME and installed native results from synthetic PipeWire gains. Keep udesk24 functional-only. Retain consent, layout and performance failures with published IDs in Git/private records. Require separate live capture, physical input and release acceptance.

# Contract

[Media](../architecture/remote-desktop-media.md) governs capture and shutdown. Check size, aligned offset and pixel extent even on authorized legacy MemFd without MAPPABLE. Require negotiated cursor. Select hardware by capability. Integration cannot restart Runtime or grant sharing.

# Evidence

- GNOME 46/udesk24/native 0.22.7 passed office/recovery but missed 55 FPS, repetition and motion (1080/1440p ~27/23 FPS, raw 32). DMA-BUF failed without fallback. MemFd bounds/cleanup passed. Fresh Portal timed out.
- 0.22.12 passed synthetic damage/cursor and nonblocking post-gap recovery. `HOST_CONSENT_TIMEOUT` blocked live timing.
- 0.22.14 passed 36 tests, synthetic 1440p60 (~47–48→59.90 FPS) and release 37320233514 checks.

# Boundaries

October 2 waiver covers performance only. Suspend on native failure, retain published predecessors, restore owned state/modes and protect credentials/captures.
