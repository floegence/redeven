---
type: Desktop Contract
title: Desktop application updates
tags: [desktop, updates, sparkle, linux, windows, security, release]
lifecycle: contract
reviewed_at: "2026-11-01"
---
# Summary

One Desktop update coordinator serves every entry. Unsupported, development or misplaced builds offer manual recovery. Serialize `idle`, `checking`, `available`, `downloading`, `ready`, `installing`, `blocked` and `error` transitions. Repeated checks reuse the operation; never start a second download.

# Contract

- Keep a compact Welcome icon with localized name/tooltip, visible focus, reduced-motion-aware checking, fixed availability dot and warning tint.
- Install once. On cleanup or identity failure block installer, restore Launcher and explain recovery. Manually install first Sparkle release before using signed DMG feed.
- Protected `redeven-release` owns credentials/publication. Exclude GitHub credentials from clients. Manual exact-main Windows artifacts stay internal to Actions.

# Boundaries

Sparkle owns macOS discovery, verification, download UI and relaunch. Runtime, Provider and Gateway never own Desktop updates. Exact bundled versions belong to dependency manifests.

# Evidence

- `redeven:desktop/src/welcome/App.tsx:1` and `redeven:desktop/src/welcome/index.css:1`
- `redeven:desktop/src/main/linuxPackageUpdateAdapter.ts:1` - Source.
