---
type: Runtime and Product Contract
title: Optional built-in browser installation
tags: [ai, computer-use, browser, installation, desktop]
lifecycle: contract
reviewed_at: "2026-11-01"
---
# Summary

Runtime enables optional Chromium by default. Only authenticated user confirmation starts a separate online installation. Disable cancels work, closes Chromium and blocks prompts while preserving bytes and site data. Floret owns waiting and continuation.

# Contract

## User contract
Open Environment Browser settings from Browser and desktop. Choose a source. Reject client URLs, paths and checksums. Never auto-enable, resume after restart, invoke a shell or substitute targets.

## Distribution and state
All Runtime suites ship `computer.zip` with official Node, published Playwright, QuickJS, FloeBrowser SDK, target media collector and helpers. Select collector before finalizing SHA-256 inventory. Preserve upstream manifest and verify digests at runtime. macOS verifies executables before deriving signed runtime digest. See [Desktop bundles](../desktop/desktop-development-bundles.md).

# Boundaries

Inspection and agents cannot install. Failed verification publishes nothing. Offer Retry or source choice.

# Evidence

- `redeven:desktop/src/main/runtimePackageCache.ts` - Source.
