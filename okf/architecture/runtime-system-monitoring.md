---
type: Runtime Contract
title: Runtime system monitoring
tags: [architecture, runtime, monitoring]
lifecycle: contract
reviewed_at: "2026-11-23"
---
# Summary

Monitor owns one CPU/memory/network/process snapshot for page and Workbench. All OS-marked loopback interfaces are excluded from the shared network counters/rates. Failed network samples never enter history or fall back to unfiltered totals; later samples recover independently while other metrics remain usable.

# Contract

## Sampling and presentation
Refresh system metrics every two seconds and processes every ten.

The compact island reads cached `system_only` via Read-protected RPC, skipping process copies, sorting and OS collection. Start on monitor access independently of Flower. Space reads six seconds apart, one outstanding per session. Stop when hidden, expanded, unauthorized or showing verified [conversation counts](../ui/flower-activity-companion.md#desktop-header-island). Reject stale-session results.

Fit Activity and Workbench charts to panel width. Use one network unit across visible uploads/downloads, even ticks and measured label gutters. Preserve per-sample units and precision in header and hover regardless of scale rounding.

Totals neither persist usage nor reset at startup.

## Network accounting
Join Go `net.Interfaces()` metadata to published gopsutil interface bytes.

Retain aggregate-counter rates across topology changes.

# Boundaries

## Failure and recovery
Enumeration/read failure, cancellation or unmatched counters invalidate the full network sample.

Retain client Retry, polling and unmount cleanup.

# Evidence

- `redeven:internal/monitor/service.go` - Source.
- `redeven:internal/monitor/network_counters_test.go` - Tests.
- `redeven:internal/envapp/ui_src/src/ui/widgets/RuntimeMonitorDensity.browser.test.tsx` - Chart layout, live updates and hover acceptance.
