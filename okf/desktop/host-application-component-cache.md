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
Bundled `host-application-package` shares identical files across architectures. Match others to pins.

## Temporary transfer ownership
Initiating document owns process and ZIP. See [pending opens](../architecture/host-applications.md#preparation).

## Honest progress and recovery
Explain reuse and missing-only downloads. Hide unknown totals and percentages. Closing reserved window retires launch.

# Boundaries

Evict Desktop graphical archives only. Exclude transfer ZIPs from capacity.

# Evidence

[Runtime adapter](../../cmd/redeven/host_application_package.go) and [Desktop tests](../../desktop/src/main/hostApplicationComponents.test.ts) cover retention, diagnostics and cancellation.
