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

- Welcome icon needs localized name/tooltip, visible focus, reduced-motion support, fixed availability dot and warning tint.
- Install once. On cleanup/identity failure block install, restore Launcher and explain recovery. Install first Sparkle release manually before signed DMG feed.
- Protected `redeven-release` owns credentials/publication. No client GitHub credentials. Keep manual exact-main Windows builds in Actions.

# Boundaries

Sparkle owns macOS checks, download UI and relaunch. Exclude Runtime, Provider and Gateway. Manifests pin bundled versions.

# Evidence

- `redeven:desktop/src/welcome/App.tsx:1` and `redeven:desktop/src/welcome/index.css:1`
- `redeven:desktop/src/main/linuxPackageUpdateAdapter.ts:1` - Source.
