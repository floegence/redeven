---
type: Runtime and Product Contract
title: Optional built-in browser installation
tags: [ai, computer-use, browser, installation, desktop]
lifecycle: contract
reviewed_at: "2026-11-01"
---
# Summary

Runtime owns optional Chromium installation, enabled by default but downloaded only after authenticated confirmation. Disable cancels/closes/blocks prompts while retaining bytes/site data. Floret owns waiting/continuation; failed verification publishes nothing and exposes Retry/source choice.

# Contract

## User contract
Open this Environment’s Browser settings from Browser and desktop. Choose a source, never a file or archive URL. No automatic re-enable, shell fallback or target substitution.

## Distribution and state
Offline and standard Runtime suites carry `computer.zip` with official Node, published Playwright, QuickJS, FloeBrowser SDK, native media collector and product helpers. Select the target collector before closing SHA-256 inventory. Preserve upstream manifest and check digests at runtime. On macOS verify executable content before deriving signed runtime digest. See [Desktop bundle contracts](../desktop/desktop-development-bundles.md).

Chromium requires separate confirmed online installation. Reject client URLs, paths and checksums. Never resume automatically after restart.

# Boundaries

Inspection and agent execution cannot install. Failed verification requires explicit retry or source change.

# Evidence

- `redeven:desktop/src/main/runtimePackageCache.ts` - Source.
