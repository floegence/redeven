---
type: Desktop Contract
title: Desktop WSL runtime operations
tags: [desktop, windows, wsl, runtime, bridge, packaging]
lifecycle: contract
reviewed_at: "2026-11-01"
---
# Summary

Windows 11 x64 runs Electron with initialized Linux x64 WSL2 targets. Manage Runtime by exact distro and user. Offer explicit recovery for missing, old or uninitialized targets and command, package or Bridge errors. Users may run suggested Microsoft WSL commands.

# Contract

## Discovery and registration
Render Main's immutable capabilities without OS inference.

## Linux Runtime lifecycle
Share SSH Linux probe, upload, install, atomic activation, startup report, inventory, exact stop and verification. Use `~/.redeven` outside `/mnt` without `systemd`. Only Environment Stop stops Runtime.

## Private Bridge and failure behavior
Foreground `wsl.exe` child `desktop-bridge` carries `redeven-desktop-placement-h2/1` via private HTTP/2 stdio. Isolate IDs, processes, Bridges, updates and lifecycle keys per distro.

## Package and update boundary
Bundle one verified `redeven_linux_amd64.tar.gz` via `managed_wsl_archive`. Never ship/run `redeven.exe`. Require Authenticode, signed NSIS metadata, signing receipts and signed n-1 to n update test for public assets.

# Boundaries

Separate Windows/WSL2 authority. Exclude Windows Runtime, SSH emulation, public ports, localhost forwarding, services and parallel lifecycle state.

# Evidence

- `redeven:desktop/src/shared/desktopPlatformCapabilities.ts:1` - Source.
