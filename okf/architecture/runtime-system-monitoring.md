---
type: Runtime Contract
title: Runtime system monitoring
tags: [architecture, runtime, monitoring]
lifecycle: contract
reviewed_at: "2026-11-23"
---
# Summary

Monitor shares CPU, memory, network and process samples across page and Workbench. Exclude OS-marked loopback interfaces from counters and rates. Drop failed network samples without unfiltered fallback. Other metrics stay usable through independent network recovery.

# Contract

## Sampling and presentation
Refresh metrics every two seconds and processes every ten. Totals neither persist usage nor reset at startup.

With monitor access independent of Redi, poll cached `system_only` via Read RPC every six seconds. Allow one request per session. Skip process copies, sorting and OS collection. Reject stale replies. Stop when hidden, expanded, unauthorized or showing verified [conversation counts](../ui/flower-activity-companion.md#desktop-header-island).

Fit charts to panel width with common visible network unit, even ticks and measured label gutters. Preserve sample precision and units in header and hover.

## Network accounting
Join Go `net.Interfaces()` to published gopsutil interface bytes. Retain aggregate rates across topology changes.

# Boundaries

## Failure and recovery
Enumeration/read failure, cancellation or unmatched counters invalidate the full network sample.

Retain client Retry, polling and unmount cleanup.

# Evidence

- `redeven:internal/monitor/service.go` - Source.
- `redeven:internal/monitor/network_counters_test.go` - Tests.
- `redeven:internal/envapp/ui_src/src/ui/widgets/RuntimeMonitorDensity.browser.test.tsx` - Chart layout, live updates and hover acceptance.
