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
The service refreshes system metrics every two seconds and process metrics every ten seconds.

The visible compact desktop island reads the cached system snapshot through the read-protected monitor RPC with `system_only`; this skips process copying, sorting and OS collection. Sampling starts once monitor access is ready, independently of Flower initialization. The island spaces reads six seconds apart, allows one outstanding request per authorized session, and stops scheduling when hidden, expanded, showing verified [conversation counts](../ui/flower-activity-companion.md#desktop-header-island), or unauthorized. A new session cannot display a late result from its predecessor.

Activity and Workbench arrange the charts by the panel's available width. The network axis uses one rate unit for the visible upload/download window and evenly spaced numeric ticks. The shared chart measures rendered labels and retains the required gutter between samples. Header and hover readings keep per-sample units and precision; scale rounding never changes the measured rates.

Totals are not a persisted usage ledger and are not reset to zero when Redeven starts.

## Network accounting
Each sample reads interface metadata through Go's `net.Interfaces()` and individual byte counters through the published gopsutil per-interface API.

Interface topology changes retain the existing aggregate-counter rate behavior rather than introducing a second rate algorithm.

# Boundaries

## Failure and recovery
Interface enumeration, counter reads, cancellation, and a counter entry without matching interface metadata fail that network sample without publishing a partial sum.

Existing client request errors retain their Retry action, subsequent polling, and cleanup on unmount.

# Evidence

- `redeven:internal/monitor/service.go` - Source.
- `redeven:internal/monitor/network_counters_test.go` - Tests.
- `redeven:internal/envapp/ui_src/src/ui/widgets/RuntimeMonitorDensity.browser.test.tsx` - Chart layout, live updates and hover acceptance.
