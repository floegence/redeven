---
type: Architecture Contract
title: Remote desktop media and input scheduling
tags: [desktop, media, input, wayland, latency]
lifecycle: contract
reviewed_at: "2026-10-25"
---
# Summary

Physical seats use a latest-sample mailbox and separate 60 Hz cursor stream. Attach media by authenticated inherited descriptor. Bounded backpressure retires the attachment to allow input release. Encoder reset starts a keyframe chain retaining transported references.

# Contract

- Intel AV1 uses publisher-verified pinned amd64 musl media-driver/GMM in the private closure, never the root DRM exporter. Copies are intentional, not zero-copy claims.
- Wayland cursor-free pixels/shapes come from one authorized PipeWire stream. Cursor-only buffers cannot restore a lost baseline. [Wayland evidence](../operations/remote-desktop-wayland-results.md#evidence) distinguishes native/browser from physical latency results.
- The privileged service owns login identity, input generation, painted-frame authority and uinput. Unprivileged media workers encode/cursor-report only. Disconnect, VT/session transition, stop or replacement release held input before new ownership.
- DRM conversion retains producer DMA-BUF. Only qualified legacy Rockchip SDR XR24 modifier `0x0800000000000051` maps through AB24 to validated linear XB24; [AFBC evidence](../operations/remote-desktop-results.md#evidence) owns that narrow exception.

# Boundaries

Synthetic probes show capability only. Upstream owns capture, codecs, input and playback. Sessions govern authority and generations.

# Evidence

Published `floe-native-apps` sources

- `host_desktop_media.py`, `host_desktop_pipewire.py`, `host_desktop_portal.py` cover capture/refinement, cursors and bounded input.
- `host_desktop_drm.py`, `hostdesktop/login_seat_linux.go`, `hostdesktop/login_service_linux.go`, `hostdesktop/login_media_linux.go` cover DRM cursors, logind/compositor checks, uinput and media lifetime.
- `host_desktop_player.mjs`, `host_desktop_encoder.py`, `native/host-desktop/nvenc.c`, `mpp.c`, `native_pixels.h` cover queues, slot ownership and encoders.
