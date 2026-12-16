---
type: Desktop Contract
title: Host application component cache
tags: [desktop, applications, cache, installation]
lifecycle: contract
reviewed_at: "2026-11-01"
---
# Summary

Published artifactcache verifies, locks and evicts Desktop components in a private directory with a seven-day idle limit and 2 GB budget. Documents own transfers and UI. Reject unknown catalogs. Report cleanup failures separately from successful preparation.

# Contract

## Acquisition and retention
Bundled Runtime `host-application-package` reuses identical common files across architectures. Match others to pinned entries.

## Temporary transfer ownership
The initiating document owns subprocess and temporary ZIP. [Preparation](../architecture/host-applications.md#preparation) governs pending opens.

## Honest progress and recovery
Explain cache reuse and missing-only downloads. During waiting/checking omit unknown totals and percentages. Closing a reserved window retires its launch.

# Boundaries

Limit eviction to Desktop graphical archives. Exclude temporary transfer ZIPs from capacity.

# Evidence

- [Runtime adapter](../../cmd/redeven/host_application_package.go) covers retention and SDK diagnostics.
- [Desktop tests](../../desktop/src/main/hostApplicationComponents.test.ts) cover cancellation, cache and temporary files.
